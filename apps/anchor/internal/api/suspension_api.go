package api

import (
	"context"
	"log/slog"

	"github.com/nanostack-dev/nanostack-framework/core/log"
	"github.com/nanostack-dev/nanostack-framework/pkg/fault"

	"anchor/internal/domain/platform"
	"anchor/internal/domain/suspension"
	"anchor/internal/security"
)

// The suspend and reactivate routes accept only a platform session
// (platformBearerAuth): no product API key can suspend (design I8). The actor
// of the record is the session's platform user.

func (s *AnchorAPI) SuspendProductUser(
	ctx context.Context, request SuspendProductUserRequestObject,
) (SuspendProductUserResponseObject, error) {
	changed, err := s.changeProductUser(
		ctx, request.ProductId, request.ProductUserId, suspension.ActionSuspend, request.Body)
	if err != nil {
		return nil, err
	}
	return SuspendProductUser200JSONResponse(changed), nil
}

func (s *AnchorAPI) ReactivateProductUser(
	ctx context.Context, request ReactivateProductUserRequestObject,
) (ReactivateProductUserResponseObject, error) {
	changed, err := s.changeProductUser(
		ctx, request.ProductId, request.ProductUserId, suspension.ActionReactivate, request.Body)
	if err != nil {
		return nil, err
	}
	return ReactivateProductUser200JSONResponse(changed), nil
}

func (s *AnchorAPI) SuspendOrganization(
	ctx context.Context, request SuspendOrganizationRequestObject,
) (SuspendOrganizationResponseObject, error) {
	changed, err := s.changeOrganization(
		ctx, request.ProductId, request.OrganizationId, suspension.ActionSuspend, request.Body)
	if err != nil {
		return nil, err
	}
	return SuspendOrganization200JSONResponse(changed), nil
}

func (s *AnchorAPI) ReactivateOrganization(
	ctx context.Context, request ReactivateOrganizationRequestObject,
) (ReactivateOrganizationResponseObject, error) {
	changed, err := s.changeOrganization(
		ctx, request.ProductId, request.OrganizationId, suspension.ActionReactivate, request.Body)
	if err != nil {
		return nil, err
	}
	return ReactivateOrganization200JSONResponse(changed), nil
}

func (s *AnchorAPI) changeProductUser(
	ctx context.Context, productID, productUserID string, action suspension.Action, body *SuspensionChangeRequest,
) (ProductUserResponse, error) {
	input, err := s.suspensionChange(ctx, productID, productUserID, action, body)
	if err != nil {
		return ProductUserResponse{}, err
	}
	changed, err := s.SuspensionService.ChangeProductUser(ctx, input)
	if err != nil {
		log.ErrorTo(ctx, s.logger, err, "failed to change product user suspension",
			slog.String("product_id", productID),
			slog.String("product_user_id", productUserID),
			slog.String("action", string(action)),
		)
		return ProductUserResponse{}, err
	}
	return mapProductUserToResponse(changed), nil
}

func (s *AnchorAPI) changeOrganization(
	ctx context.Context, productID, organizationID string, action suspension.Action, body *SuspensionChangeRequest,
) (ProductOrganizationResponse, error) {
	input, err := s.suspensionChange(ctx, productID, organizationID, action, body)
	if err != nil {
		return ProductOrganizationResponse{}, err
	}
	changed, err := s.SuspensionService.ChangeOrganization(ctx, input)
	if err != nil {
		log.ErrorTo(ctx, s.logger, err, "failed to change organization suspension",
			slog.String("product_id", productID),
			slog.String("organization_id", organizationID),
			slog.String("action", string(action)),
		)
		return ProductOrganizationResponse{}, err
	}
	return mapOrganizationToResponse(changed), nil
}

// suspensionChange builds the change with the session's platform user as the
// actor.
func (s *AnchorAPI) suspensionChange(
	ctx context.Context, productID, subjectID string, action suspension.Action, body *SuspensionChangeRequest,
) (suspension.ChangeInput, error) {
	actor, err := s.sessionActor(ctx)
	if err != nil {
		return suspension.ChangeInput{}, err
	}
	reason := ""
	if body != nil {
		reason = body.Reason
	}
	return suspension.ChangeInput{
		ProductID: productID,
		SubjectID: subjectID,
		Action:    action,
		Reason:    reason,
		Actor:     actor,
	}, nil
}

func (s *AnchorAPI) sessionActor(ctx context.Context) (suspension.Actor, error) {
	userID, err := security.GetCurrentUserID(ctx)
	if err != nil {
		return suspension.Actor{}, err
	}
	tenantID, err := security.GetTenantID(ctx)
	if err != nil {
		return suspension.Actor{}, err
	}
	member, err := s.PlatformUserService.GetPlatformUserByUserID(ctx, platform.GetPlatformUserByUserIDInput{
		TenantID: tenantID,
		UserID:   userID,
	})
	if err != nil {
		return suspension.Actor{}, err
	}
	if member == nil {
		// The middleware refuses a session whose platform user is gone.
		return suspension.Actor{}, fault.ErrUnauthorized
	}
	return suspension.Actor{PlatformUserID: member.ID, Email: member.Email}, nil
}

func mapSuspensionToResponse(in *suspension.Suspension) *Suspension {
	if in == nil {
		return nil
	}
	return &Suspension{Reason: in.Reason, ActorEmail: in.ActorEmail, SuspendedAt: in.SuspendedAt}
}
