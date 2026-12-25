package permission

import (
	"github.com/nanostack-dev/nanostack-framework/pkg/fault"
)

// Permission-specific business rule errors.
var (
	ErrPermissionNotFound = fault.NotFound(
		"PERMISSION_NOT_FOUND",
		"Permission does not exist",
	)
)
