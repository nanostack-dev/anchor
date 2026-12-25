package platform

import (
	"strings"

	"github.com/nanostack-dev/nanostack-framework/db/search"

	"anchor/internal/searchvalid"
)

type DeletePlatformUserInput struct {
	TenantID       string `validate:"required,notblank"`
	PlatformUserID string `validate:"required,notblank"`
}

type GetPlatformUserInput struct {
	TenantID       string `validate:"required,notblank"`
	PlatformUserID string `validate:"required,notblank"`
}

type SearchPlatformUserFilter struct {
	IDs    []string `validate:"omitempty,dive,notblank"`
	Emails []string `validate:"omitempty,dive,email"`
	Roles  []TenantRole
}

type SortFieldPlatformUser string

const (
	SortFieldPlatformUserCreatedAt SortFieldPlatformUser = "created_at"
	SortFieldPlatformUserUpdatedAt SortFieldPlatformUser = "updated_at"
	SortFieldPlatformUserEmail     SortFieldPlatformUser = "email"
	SortFieldPlatformUserRole      SortFieldPlatformUser = "role"
)

type SearchPlatformUsersInput struct {
	TenantID string                                                          `validate:"required,notblank"`
	Request  search.Request[SearchPlatformUserFilter, SortFieldPlatformUser] `validate:"required"`
}

// Validate checks the input, the sort the client named and the roles it filters
// on. A role compares without regard to letter case, as the search does.
func (in SearchPlatformUsersInput) Validate() error {
	if err := searchvalid.ValidateRequest(in, in.Request,
		SortFieldPlatformUserCreatedAt,
		SortFieldPlatformUserUpdatedAt,
		SortFieldPlatformUserEmail,
		SortFieldPlatformUserRole); err != nil {
		return err
	}
	if in.Request.Filter == nil {
		return nil
	}
	roles := make([]string, len(in.Request.Filter.Roles))
	for i, role := range in.Request.Filter.Roles {
		roles[i] = strings.ToLower(string(role))
	}
	return searchvalid.ValidateOneOf("filter.roles", roles,
		[]string{strings.ToLower(string(TenantRoleOwner)), strings.ToLower(string(TenantRoleAdmin))})
}

type GetPlatformUserByUserIDInput struct {
	TenantID string `validate:"required,notblank"`
	UserID   string `validate:"required,notblank"`
}
