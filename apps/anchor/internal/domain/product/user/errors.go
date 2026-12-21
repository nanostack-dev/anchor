package user

import "github.com/nanostack-dev/nanostack-framework/pkg/fault"

var ErrProductUserNotFound = fault.NotFound(
	"PRODUCT_USER_NOT_FOUND",
	"This product has no user with that identifier",
)

// ErrProductUserSuspended refuses to add a suspended product user to an
// organization: a membership create or an invitation accept that names it.
var ErrProductUserSuspended = fault.Conflict(
	"PRODUCT_USER_SUSPENDED",
	"This product user is suspended and cannot join an organization",
)
