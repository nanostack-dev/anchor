package permission

import (
	"github.com/nanostack-dev/nanostack-framework/db/search"

	"anchor/internal/searchvalid"
)

type FindProductPermissionInput struct {
	ProductID string `json:"product_id" validate:"required,notblank"`
	Name      string `json:"name"       validate:"required,permission_name"`
}

type SearchProductPermissionFilter struct {
	Names []string `json:"names,omitempty" validate:"omitempty,dive,permission_name"`
}

type SortFieldProductPermission string

const (
	SortFieldProductPermissionID        SortFieldProductPermission = "id"
	SortFieldProductPermissionResource  SortFieldProductPermission = "resource"
	SortFieldProductPermissionCreatedAt SortFieldProductPermission = "created_at"
	SortFieldProductPermissionUpdatedAt SortFieldProductPermission = "updated_at"
	SortFieldProductPermissionName      SortFieldProductPermission = "name"
)

type SearchProductPermissionInput struct {
	ProductID string                                                                    `json:"product_id" validate:"required,notblank"`
	Request   search.Request[SearchProductPermissionFilter, SortFieldProductPermission] `json:"request"    validate:"required"`
}

// Validate checks the input and the sort the client named.
func (in SearchProductPermissionInput) Validate() error {
	return searchvalid.ValidateRequest(in, in.Request,
		SortFieldProductPermissionID,
		SortFieldProductPermissionName,
		SortFieldProductPermissionResource,
		SortFieldProductPermissionCreatedAt,
		SortFieldProductPermissionUpdatedAt)
}
