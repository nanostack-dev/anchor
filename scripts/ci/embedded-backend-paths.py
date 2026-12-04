#!/usr/bin/env python3
"""Every file a Go binary embeds is a backend path in the CI workflow.

A file read by `//go:embed` changes the binary as much as a Go file does, but
only the paths in the workflow decide whether a push to main builds and
deploys the backend. Two lists answer that question:

- the `push` trigger's `paths:` filter (GitHub globbing: `*` stops at `/`,
  `**` crosses it), which decides whether the workflow starts at all;
- `backend_patterns` of the detect_changes job (bash `[[ file == pattern ]]`,
  where `*` crosses `/`), which decides whether the backend is built and
  deployed.

On 2026-12-04 two echopoint connector catalog fixes changed only
internal/domain/remotemcp/catalog.json, which neither list held: no run
started, the next push skipped the backend, and neither fix reached dev or
prod (https://github.com/nanostack-dev/echopoint/blob/main/docs/postmortems/2026-12-04-embedded-catalog-skipped-deploy.md).
The same file lives in scripts/ci/ of every repository that deploys a Go
binary from these two lists; change them together.

This check reads every `//go:embed` directive in non-test Go files, expands
it to the files it embeds, and fails when a file matches no pattern of either
list. Usage: embedded-backend-paths.py [workflow] (default
.github/workflows/go.yml), run from the repository root.
"""

import glob
import os
import re
import shlex
import sys

SKIP_DIRS = {".git", "node_modules", "worktrees", "vendor"}


def block_items(lines, start, indent):
    """Lines after `start` indented deeper than `indent`, stripped."""
    items = []
    for line in lines[start + 1:]:
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if len(line) - len(line.lstrip()) <= indent:
            break
        items.append(line.strip())
    return items


def unquote(value):
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
        return value[1:-1]
    return value


def workflow_lists(path):
    """The push `paths:` filter and backend_patterns of the workflow."""
    with open(path, encoding="utf-8") as handle:
        lines = handle.read().splitlines()
    push_paths, backend = None, None
    in_push = None
    for number, line in enumerate(lines):
        stripped = line.strip()
        indent = len(line) - len(line.lstrip())
        if stripped == "push:":
            in_push = indent
            continue
        if in_push is not None and stripped and not stripped.startswith("#") and indent <= in_push:
            in_push = None
        if in_push is not None and stripped == "paths:" and push_paths is None:
            push_paths = [
                unquote(item[1:]) for item in block_items(lines, number, indent) if item.startswith("-")
            ]
        if stripped.startswith("backend_patterns:") and backend is None:
            backend = block_items(lines, number, indent)
    if push_paths is None:
        sys.exit(f"{path}: no `paths:` list under `on.push`.")
    if backend is None:
        sys.exit(f"{path}: no `backend_patterns:` block.")
    return push_paths, backend


def github_regex(pattern):
    """GitHub `paths:` globbing: `**/` is any directory prefix, `**` any
    characters, `*` any characters but `/`."""
    if re.search(r"[?+\[\]]", pattern):
        sys.exit(f"Unsupported character in paths pattern {pattern!r}; teach this check its meaning.")
    out, i = "", 0
    while i < len(pattern):
        if pattern.startswith("**/", i):
            out, i = out + "(?:.*/)?", i + 3
        elif pattern.startswith("**", i):
            out, i = out + ".*", i + 2
        elif pattern[i] == "*":
            out, i = out + "[^/]*", i + 1
        else:
            out, i = out + re.escape(pattern[i]), i + 1
    return re.compile(out + r"\Z")


def bash_regex(pattern):
    """bash `[[ file == pattern ]]`: `*` is any characters, `/` included."""
    if re.search(r"[?\[\]]", pattern):
        sys.exit(f"Unsupported character in backend pattern {pattern!r}; teach this check its meaning.")
    return re.compile("".join(".*" if c == "*" else re.escape(c) for c in pattern) + r"\Z")


def github_match(patterns, path):
    matched = False
    for pattern in patterns:
        negate = pattern.startswith("!")
        if github_regex(pattern[1:] if negate else pattern).match(path):
            matched = not negate
    return matched


def bash_match(patterns, path):
    return any(bash_regex(pattern).match(path) for pattern in patterns)


EMBED = re.compile(r"^\s*//go:embed\s+(.+)$")


def embed_directives(root):
    """(go file, pattern) for every //go:embed in a non-test Go file."""
    for directory, dirs, files in os.walk(root):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
        for name in sorted(files):
            if not name.endswith(".go") or name.endswith("_test.go"):
                continue
            path = os.path.join(directory, name)
            with open(path, encoding="utf-8", errors="replace") as handle:
                for line in handle:
                    match = EMBED.match(line)
                    if not match:
                        continue
                    # Go accepts space-separated patterns, each optionally
                    # quoted with "..." or `...`.
                    for pattern in shlex.split(match.group(1).replace("`", '"')):
                        yield path, pattern


def embedded_files(root, go_file, pattern):
    """Repository-relative files a pattern embeds. Go's `*` stops at `/`,
    like glob's; a matched directory embeds everything under it."""
    if pattern.startswith("all:"):
        pattern = pattern[len("all:"):]
    base = os.path.dirname(go_file)
    files = []
    for match in glob.glob(os.path.join(base, pattern)):
        if os.path.isdir(match):
            for directory, dirs, names in os.walk(match):
                dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
                files += [os.path.join(directory, n) for n in names]
        else:
            files.append(match)
    return sorted(os.path.relpath(f, root).replace(os.sep, "/") for f in files)


def main():
    workflow = sys.argv[1] if len(sys.argv) > 1 else ".github/workflows/go.yml"
    root = "."
    push_paths, backend = workflow_lists(workflow)
    missing, total = [], 0
    for go_file, pattern in embed_directives(root):
        source = os.path.relpath(go_file, root)
        files = embedded_files(root, go_file, pattern)
        if not files:
            missing.append(f"{source}: //go:embed {pattern} matches no file here (is its folder excluded from this check?)")
            continue
        for path in files:
            total += 1
            lists = [
                name
                for name, ok in (
                    ("the push `paths:` filter", github_match(push_paths, path)),
                    ("backend_patterns", bash_match(backend, path)),
                )
                if not ok
            ]
            if lists:
                missing.append(f"{path} (//go:embed {pattern} in {source}) is not in {' or '.join(lists)}")
    if missing:
        print(f"{workflow}: embedded files that would not build or deploy the backend:")
        for line in missing:
            print(f"  {line}")
        print("Add each to both lists, so a change to it alone builds and deploys the backend.")
        return 1
    print(f"All {total} embedded files are in the push `paths:` filter and backend_patterns of {workflow}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
