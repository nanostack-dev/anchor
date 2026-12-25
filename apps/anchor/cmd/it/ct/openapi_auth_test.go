package ct_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/stretchr/testify/require"

	itshared "anchor/cmd/it/shared"
)

func TestOpenAPIInvalidBearerRefused(t *testing.T) {
	t.Parallel()

	// The owner's own token with its expiry moved to the past, so only the
	// expiry can refuse it.
	expired, err := itshared.JWTHelper.ValidateAccessToken(testOwnerUser(t).AccessToken)
	require.NoError(t, err)
	expired.ExpiresAt = jwt.NewNumericDate(time.Now().Add(-time.Minute))
	sign := func(secret string, claims jwt.Claims) string {
		token, signErr := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(secret))
		require.NoError(t, signErr)
		return token
	}
	tokens := map[string]string{
		"A forged":   sign("another-secret", jwt.MapClaims{"sub": "1234567890"}),
		"An expired": sign("secret", expired),
	}

	routes, components := loadSecurityRouteCases(t)
	fx := newSecurityFixture(t)
	for _, route := range routes {
		if route.IsPublic {
			continue
		}
		for kind, token := range tokens {
			t.Run(kind+" bearer token cannot access "+route.OperationID, func(t *testing.T) {
				headers := map[string]string{"Authorization": bearerPrefix + token}
				resp := securitySendRequest(t, route, components, headers, fx)
				defer resp.Body.Close()
				require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
			})
		}
	}
}
