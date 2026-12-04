#!/usr/bin/env python3
"""Fail a change that breaks the migration rules.

Usage: scripts/check-migrations.py [--base REF]   (default origin/main)

Compares REF...HEAD under apps/anchor/migrations and fails when
  1. a migration already on REF is modified, deleted or renamed (migrations are
     append-only: dev and prod may have run them, so a change is a new migration);
  2. an added *.up.sql contains CHECK (, CREATE TRIGGER or CREATE FUNCTION
     (business rules live in Go; only the update_updated_at_column() touch stays).
"""

import argparse
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MIGRATIONS = "apps/anchor/migrations"
# The shared updated_at touch is the one sanctioned trigger and function.
ALLOWED_FUNCTION = "update_updated_at_column"
BANNED = [
    (re.compile(r"\bCHECK\s*\(", re.I), "a CHECK constraint"),
    (re.compile(r"\bCREATE\s+TRIGGER\b", re.I), "a trigger"),
    (re.compile(r"\bCREATE\s+(OR\s+REPLACE\s+)?FUNCTION\b", re.I), "a function"),
]


def git(root, *args):
    return subprocess.run(["git", "-C", str(root), *args], check=True, capture_output=True, text=True).stdout


def strip_comments(sql):
    sql = re.sub(r"/\*.*?\*/", "", sql, flags=re.S)
    return re.sub(r"--[^\n]*", "", sql)


def check_history(root, base):
    """Messages for each existing migration the change modifies, deletes or renames."""
    out = git(root, "diff", "--name-status", "--diff-filter=MDR", f"{base}...HEAD", "--", MIGRATIONS)
    problems = []
    for line in out.splitlines():
        status, *paths = line.split("\t")
        problems.append(
            f"{' -> '.join(paths)}: migration is {'renamed' if status[0] == 'R' else 'modified' if status == 'M' else 'deleted'}; "
            "a migration already on main is append-only, so revert this and add a new migration with the next number."
        )
    return problems


def check_added(root, base):
    """Messages for each business rule an added up migration puts in SQL."""
    out = git(root, "diff", "--name-only", "--diff-filter=A", f"{base}...HEAD", "--", MIGRATIONS)
    problems = []
    for name in out.splitlines():
        if not name.endswith(".up.sql"):
            continue
        sql = strip_comments((root / name).read_text())
        for pattern, what in BANNED:
            for match in pattern.finditer(sql):
                statement = sql[match.start() : sql.find(";", match.start()) + 1 or None]
                if what != "a CHECK constraint" and ALLOWED_FUNCTION in statement:
                    continue
                problems.append(
                    f"{name}: adds {what}; keep business rules out of SQL: use a validator tag or service logic "
                    f"(only {ALLOWED_FUNCTION}() is allowed)."
                )
                break
    return problems


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="origin/main")
    parser.add_argument("--root", default=str(ROOT), help="repository to check (for tests)")
    args = parser.parse_args(argv)
    root = Path(args.root)
    problems = check_history(root, args.base) + check_added(root, args.base)
    for problem in problems:
        print(f"check-migrations: {problem}", file=sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
