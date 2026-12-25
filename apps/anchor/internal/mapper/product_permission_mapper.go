package mapper

import (
	"anchor/internal/db/gen/anchor/public/model"
	"anchor/internal/domain/permission"
)

type ProductPermissionMapper struct{}

func NewProductPermissionMapper() *ProductPermissionMapper {
	return &ProductPermissionMapper{}
}

func (m *ProductPermissionMapper) ToDomain(entity model.ProductPermissions) permission.ProductPermission {
	return permission.ProductPermission{
		ProductID:   entity.ProductID,
		Name:        entity.Name,
		Description: entity.Description,
		CreatedAt:   entity.CreatedAt,
		UpdatedAt:   entity.UpdatedAt,
	}
}

func (m *ProductPermissionMapper) ToEntity(domain permission.ProductPermission) model.ProductPermissions {
	return model.ProductPermissions{
		ProductID:   domain.ProductID,
		Name:        domain.Name,
		Description: domain.Description,
		CreatedAt:   domain.CreatedAt,
		UpdatedAt:   domain.UpdatedAt,
	}
}
