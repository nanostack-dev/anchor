package service

import (
	"context"
	"log/slog"

	"github.com/nanostack-dev/nanostack-framework/core/log"

	"github.com/nanostack-dev/nanostack-framework/db/search"
	"github.com/nanostack-dev/nanostack-framework/pkg/fault"
	"github.com/nanostack-dev/nanostack-framework/pkg/validate"

	"anchor/internal/domain/permission"
	"anchor/internal/repository"
)

type PermissionService interface {
	FindByProductAndPermissionName(
		ctx context.Context, input permission.FindProductPermissionInput,
	) (permission.ProductPermission, error)
	SearchByProductID(
		ctx context.Context, q repository.ProductPermissionSearch,
	) (search.Result[permission.ProductPermission], error)
}

type permissionService struct {
	permissionRepo repository.ProductPermissionRepository
	logger         *slog.Logger
}

func NewPermissionService(
	permissionRepo repository.ProductPermissionRepository,
	logger *slog.Logger,
) PermissionService {
	return &permissionService{
		permissionRepo: permissionRepo,
		logger:         logger.With(slog.String("component", "permission_service")),
	}
}

func (s *permissionService) FindByProductAndPermissionName(
	ctx context.Context, input permission.FindProductPermissionInput,
) (permission.ProductPermission, error) {
	logger := s.logger.With(slog.String("operation", "FindByProductAndPermissionName"))

	if err := validate.ValidateStruct(input); err != nil {
		return permission.ProductPermission{}, err
	}

	found, err := s.permissionRepo.FindByProductIDAndPermissionName(
		ctx, input.ProductID, input.Name,
	)
	if err != nil {
		logger.ErrorContext(ctx, "failed to find permission",
			slog.String("product_id", input.ProductID),
			slog.String("name", input.Name),
			log.Err(err),
		)
		return permission.ProductPermission{}, fault.ErrUnexpected
	}

	return found.ToResult(permission.ErrPermissionNotFound).Value()
}

func (s *permissionService) SearchByProductID(
	ctx context.Context, q repository.ProductPermissionSearch,
) (search.Result[permission.ProductPermission], error) {
	logger := s.logger.With(slog.String("operation", "SearchByProductID"))

	result, err := s.permissionRepo.SearchByProduct(ctx, q)
	if err != nil {
		if search.IsClientError(err) {
			return search.Result[permission.ProductPermission]{}, err
		}
		logger.ErrorContext(ctx, "failed to search permissions",
			slog.String("product_id", q.Scope()),
			log.Err(err),
		)
		return search.Result[permission.ProductPermission]{}, fault.ErrUnexpected
	}

	return result, nil
}
