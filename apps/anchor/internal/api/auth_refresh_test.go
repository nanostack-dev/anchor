package api_test

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"anchor/internal/api"
	"anchor/internal/domain/auth"
	"anchor/internal/service"
	"anchor/internal/service/config"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type refreshingAuth struct {
	service.AuthService

	err error
}

func (a refreshingAuth) RefreshToken(context.Context, auth.RefreshTokenInput) (auth.LoginOutput, error) {
	return auth.LoginOutput{}, a.err
}

func refreshWith(t *testing.T, authErr error) (api.RefreshTokenResponseObject, error) {
	t.Helper()
	handlers := newRefreshAPI(refreshingAuth{err: authErr})
	token := "presented"
	return handlers.RefreshToken(t.Context(), api.RefreshTokenRequestObject{
		Params: api.RefreshTokenParams{RefreshToken: &token},
	})
}

func newRefreshAPI(authService service.AuthService) *api.AnchorAPI {
	return api.NewAPI(
		nil, authService, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil,
		nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil,
		&config.CoreConfig{}, slog.New(slog.DiscardHandler),
	)
}

func TestRefreshTokenRefusal(t *testing.T) {
	t.Parallel()

	t.Run("A refused refresh token answers 401 and clears the cookie", func(t *testing.T) {
		t.Parallel()

		response, err := refreshWith(t, service.ErrTokenRefreshFailed)

		require.NoError(t, err)
		recorder := httptest.NewRecorder()
		require.NoError(t, response.VisitRefreshTokenResponse(recorder))
		assert.Equal(t, http.StatusUnauthorized, recorder.Code)
		assert.Contains(t, recorder.Header().Get("Set-Cookie"), "1970")
	})

	t.Run("An empty cookie answers 401", func(t *testing.T) {
		t.Parallel()
		empty := ""

		response, err := newRefreshAPI(nil).RefreshToken(t.Context(), api.RefreshTokenRequestObject{
			Params: api.RefreshTokenParams{RefreshToken: &empty},
		})

		require.NoError(t, err)
		assert.IsType(t, api.RefreshToken401Response{}, response)
	})

	t.Run("A failure to check the token is an error, not a sign-out", func(t *testing.T) {
		t.Parallel()
		outage := errors.New("database unavailable")

		response, err := refreshWith(t, outage)

		require.ErrorIs(t, err, outage)
		assert.Nil(t, response)
	})
}
