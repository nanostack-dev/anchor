package api

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/nanostack-dev/nanostack-framework/core/log"
	"github.com/nanostack-dev/nanostack-framework/pkg/functional"

	"anchor/internal/domain/auth"
	"anchor/internal/domain/platform"
	"anchor/internal/service"
)

const refreshTokenCookieName = "refresh_token"

func mapAuthUserToAPIUserResponse(user *platform.User) UserResponse {
	return UserResponse{
		Id:    user.ID,
		Email: user.Email,
		Role:  string(user.Role),
	}
}

func (s *AnchorAPI) setRefreshTokenCookie(token string, expiresAt time.Time) *string {
	if s.CoreConfig.IsDevelopment() {
		s.logger.Warn("Running in development mode - using insecure cookie settings")
	}
	return s.refreshTokenCookie(token, expiresAt)
}

func (s *AnchorAPI) clearRefreshTokenCookie() *string {
	return s.refreshTokenCookie("", time.Unix(0, 0))
}

// refreshTokenCookie renders the cookie. A browser replaces or clears it only
// when its name and path match the ones it was set with.
func (s *AnchorAPI) refreshTokenCookie(value string, expiresAt time.Time) *string {
	isDev := s.CoreConfig.IsDevelopment()
	sameSite := http.SameSiteNoneMode // Required for cross-origin in production
	if isDev {
		sameSite = http.SameSiteLaxMode // Better for localhost development
	}

	//nolint:gosec // Local development needs a non-Secure refresh cookie on localhost.
	cookie := http.Cookie{
		Name:     refreshTokenCookieName,
		Value:    value,
		Path:     "/v1/auth/refresh",
		Expires:  expiresAt,
		HttpOnly: true,
		Secure:   !isDev,
		SameSite: sameSite,
	}
	return new(cookie.String())
}

func (s *AnchorAPI) Login(ctx context.Context, request LoginRequestObject) (
	LoginResponseObject, error,
) {
	loginInput := auth.LoginInput{
		Email:    request.Body.Email,
		Password: request.Body.Password,
	}

	loginResponse, err := s.AuthService.Login(ctx, loginInput)
	if err != nil {
		return nil, err
	}

	responseBody := AuthTokenResponse{
		AccessToken:  loginResponse.AccessToken,
		RefreshToken: loginResponse.RefreshToken,
	}

	response := Login200JSONResponse{
		Body: responseBody,
		Headers: Login200ResponseHeaders{
			SetCookie: s.setRefreshTokenCookie(responseBody.RefreshToken, loginResponse.RefreshExpiresAt),
		},
	}

	return response, nil
}

func (s *AnchorAPI) RefreshToken(
	ctx context.Context, request RefreshTokenRequestObject,
) (RefreshTokenResponseObject, error) {
	if strings.TrimSpace(functional.FromPtr(request.Params.RefreshToken).OrElse("")) == "" {
		return RefreshToken401Response{
			Headers: RefreshToken401ResponseHeaders{
				SetCookie: s.clearRefreshTokenCookie(),
			},
		}, nil
	}
	refreshTokenValue := *request.Params.RefreshToken

	refreshInput := auth.RefreshTokenInput{
		RefreshToken: refreshTokenValue,
	}
	refreshResponse, err := s.AuthService.RefreshToken(ctx, refreshInput)
	// Any other error says nothing about the token, so the cookie stays.
	if err != nil && !errors.Is(err, service.ErrTokenRefreshFailed) {
		return nil, err
	}
	if err != nil {
		log.ErrorTo(ctx, s.logger, err, "Error refreshing token")
		return RefreshToken401Response{
			Headers: RefreshToken401ResponseHeaders{
				SetCookie: s.clearRefreshTokenCookie(),
			},
		}, nil
	}
	responseBody := AuthTokenResponse{
		AccessToken:  refreshResponse.AccessToken,
		RefreshToken: refreshResponse.RefreshToken,
	}

	response := RefreshToken200JSONResponse{
		Body: responseBody,
		Headers: RefreshToken200ResponseHeaders{
			SetCookie: s.setRefreshTokenCookie(responseBody.RefreshToken, refreshResponse.RefreshExpiresAt),
		},
	}
	return response, nil
}

func (s *AnchorAPI) Register(
	ctx context.Context, request RegisterRequestObject,
) (RegisterResponseObject, error) {
	registerInput := auth.RegisterInput{
		Email:          request.Body.Email,
		Password:       request.Body.Password,
		InvitationCode: request.Body.InvitationCode,
		TenantName:     request.Body.TenantName,
	}

	createdPlatformUser, err := s.AuthService.Register(ctx, registerInput)
	if err != nil {
		return nil, err
	}

	loginResponse, err := s.AuthService.StartSession(ctx, createdPlatformUser)
	if err != nil {
		log.ErrorTo(ctx, s.logger, err, "Error starting session immediately after registration",
			slog.String("email", registerInput.Email),
			slog.String("tenant_id", createdPlatformUser.PlatformTenantID),
		)
		return nil, err
	}

	responseBody := AuthTokenResponse{
		AccessToken:  loginResponse.AccessToken,
		RefreshToken: loginResponse.RefreshToken,
	}

	response := Register200JSONResponse{
		Body: responseBody,
		Headers: Register200ResponseHeaders{
			SetCookie: s.setRefreshTokenCookie(responseBody.RefreshToken, loginResponse.RefreshExpiresAt),
		},
	}

	return response, nil
}

func (s *AnchorAPI) Logout(
	ctx context.Context, _ LogoutRequestObject,
) (LogoutResponseObject, error) {
	logoutInput := auth.LogoutInput{AccessToken: logoutAccessTokenFromContext(ctx)}
	if err := s.AuthService.Logout(ctx, logoutInput); err != nil {
		return nil, err
	}
	return Logout204Response{
		Headers: Logout204ResponseHeaders{
			SetCookie: s.clearRefreshTokenCookie(),
		},
	}, nil
}
