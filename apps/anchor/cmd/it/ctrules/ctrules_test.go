// Package ctrules holds the mechanical checks on the component-test package
// cmd/it/ct. It reads the sources and needs no containers.
package ctrules_test

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const ctDir = "../ct"

// notParallelMarker is the comment that lets a CT stay serial.
const notParallelMarker = "Not parallel: "

// serialWithoutMarker lists the CTs that predate the rule and run serially
// without a marker on the function. Do not add to it: call t.Parallel() or put
// the "Not parallel" comment on the function, and delete an entry once fixed.
var serialWithoutMarker = map[string]bool{
	// Timing comparison; the marker is missing on the function.
	"TestLoginTakesAsLongForAnUnknownEmail": true,
	// These three share the mailpit inbox; the file-level marker is detached from the functions.
	"TestSendEmailKeepsALineBreakOutOfTheHeaders":    true,
	"TestSendEmailRefusesADraftForAProductKey":       true,
	"TestSendEmailRetryOfAFailedSendKeepsItsMessage": true,
}

// TestEveryCTIsParallelOrExplainsWhy fails on a top-level CT that neither calls
// t.Parallel() as its first statement nor carries a "// Not parallel: <reason>"
// comment.
func TestEveryCTIsParallelOrExplainsWhy(t *testing.T) {
	t.Parallel()

	files, err := filepath.Glob(filepath.Join(ctDir, "*_test.go"))
	if err != nil || len(files) == 0 {
		t.Fatalf("no component test files under %s: %v", ctDir, err)
	}
	fset := token.NewFileSet()
	for _, file := range files {
		parsed, parseErr := parser.ParseFile(fset, file, nil, parser.ParseComments)
		if parseErr != nil {
			t.Fatalf("parse %s: %v", file, parseErr)
		}
		for _, decl := range parsed.Decls {
			fn, ok := decl.(*ast.FuncDecl)
			if !ok || !isTopLevelTest(fn) {
				continue
			}
			if startsWithParallel(fn) || hasNotParallelReason(fn) || serialWithoutMarker[fn.Name.Name] {
				continue
			}
			t.Errorf(
				"%s: %s must call t.Parallel() as its first statement, or carry a "+
					"`// Not parallel: <reason>.` comment",
				fset.Position(fn.Pos()), fn.Name.Name,
			)
		}
	}
}

// TestCTHasNoSubPackages fails on a folder under cmd/it/ct: every Go package
// pays a full container and app setup, so a new CT goes in the root package.
func TestCTHasNoSubPackages(t *testing.T) {
	t.Parallel()

	err := filepath.WalkDir(ctDir, func(path string, entry os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() && path != ctDir {
			t.Errorf(
				"%s: cmd/it/ct has no sub-packages; put the test in the root cmd/it/ct package",
				path,
			)
			return filepath.SkipDir
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

func isTopLevelTest(fn *ast.FuncDecl) bool {
	if fn.Recv != nil || !strings.HasPrefix(fn.Name.Name, "Test") || fn.Name.Name == "TestMain" {
		return false
	}
	params := fn.Type.Params.List
	if len(params) != 1 {
		return false
	}
	star, ok := params[0].Type.(*ast.StarExpr)
	if !ok {
		return false
	}
	sel, ok := star.X.(*ast.SelectorExpr)
	return ok && sel.Sel.Name == "T"
}

func startsWithParallel(fn *ast.FuncDecl) bool {
	if fn.Body == nil || len(fn.Body.List) == 0 {
		return false
	}
	stmt, ok := fn.Body.List[0].(*ast.ExprStmt)
	if !ok {
		return false
	}
	call, ok := stmt.X.(*ast.CallExpr)
	if !ok {
		return false
	}
	sel, ok := call.Fun.(*ast.SelectorExpr)
	return ok && sel.Sel.Name == "Parallel"
}

func hasNotParallelReason(fn *ast.FuncDecl) bool {
	if fn.Doc == nil {
		return false
	}
	for _, comment := range fn.Doc.List {
		text := strings.TrimSpace(strings.TrimPrefix(comment.Text, "//"))
		if reason, found := strings.CutPrefix(text, notParallelMarker); found && strings.TrimSpace(reason) != "" {
			return true
		}
	}
	return false
}
