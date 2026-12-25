package repository_test

import (
	"database/sql"
	"encoding/json"
	"testing"

	_ "github.com/lib/pq"
	"github.com/stretchr/testify/require"

	"anchor/internal/domain/email"
	"anchor/internal/email/repository"
	"anchor/internal/mapper"
)

func TestSaveExamplesReturnsAnEncodingErrorInsteadOfErasingThem(t *testing.T) {
	t.Parallel()
	unreachable, err := sql.Open("postgres", "host=127.0.0.1 port=1 sslmode=disable")
	require.NoError(t, err)
	t.Cleanup(func() { _ = unreachable.Close() })
	templates := repository.NewTemplateRepository(unreachable, &mapper.EmailTemplateMapper{})

	err = templates.SaveExamples(t.Context(), "ten_test", "prd_test", "emt_test", []email.TemplateExample{
		{ID: "ex_test", Name: "Unencodable", Variables: map[string]any{"value": make(chan int)}},
	})

	var unsupported *json.UnsupportedTypeError
	require.ErrorAs(t, err, &unsupported)
}
