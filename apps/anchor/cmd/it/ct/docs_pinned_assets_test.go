package ct_test

import (
	"io"
	"net/http"
	"regexp"
	"testing"

	itshared "anchor/cmd/it/shared"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

var (
	caseExternalScriptTag = regexp.MustCompile(`(?is)<script\b[^>]*\bsrc\s*=\s*["']https?://[^"']+["'][^>]*>`)
	caseExternalStyleTag  = regexp.MustCompile(`(?is)<link\b[^>]*\bhref\s*=\s*["']https?://[^"']+["'][^>]*>`)
	caseTagURL            = regexp.MustCompile(`(?is)\b(?:src|href)\s*=\s*["'](https?://[^"']+)["']`)
	caseIntegrityAttr     = regexp.MustCompile(`(?is)\bintegrity\s*=\s*["']sha(?:256|384|512)-[^"']+["']`)
	casePinnedVersion     = regexp.MustCompile(`@\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?/`)
)

func TestDocsPinsItsExternalAssets(t *testing.T) {
	t.Parallel()

	// /docs on the API origin must not run a floating, integrity-free third-party script.
	docsResp, err := http.Get(itshared.ServerURL + "/docs")
	require.NoError(t, err)
	docsBody, err := io.ReadAll(docsResp.Body)
	_ = docsResp.Body.Close()
	require.NoError(t, err)

	require.Equal(t, http.StatusOK, docsResp.StatusCode)
	tags := append(
		caseExternalScriptTag.FindAllString(string(docsBody), -1),
		caseExternalStyleTag.FindAllString(string(docsBody), -1)...,
	)
	require.NotEmpty(t, tags)
	for _, tag := range tags {
		m := caseTagURL.FindStringSubmatch(tag)
		require.Len(t, m, 2)
		url := m[1]
		hasIntegrity := caseIntegrityAttr.MatchString(tag)
		pinned := casePinnedVersion.MatchString(url)
		assert.True(t, hasIntegrity && pinned, "%s needs a pinned version and an integrity hash", url)
	}
}
