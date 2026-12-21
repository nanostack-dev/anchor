// Package suspension holds the vocabulary of a Suspension: a platform user's
// decision, with a reason, that a product user or an organization may no
// longer act, and the record each suspend and reactivate leaves.
//
// Design: echopoint docs/design/account-suspension/design.md (D1, D2).
package suspension

import (
	"time"

	"github.com/nanostack-dev/nanostack-framework/pkg/ids"
)

// SubjectType names what a record suspends or reactivates.
type SubjectType string

const (
	SubjectProductUser  SubjectType = "product_user"
	SubjectOrganization SubjectType = "organization"
)

// Action is what a record did.
type Action string

const (
	ActionSuspend    Action = "suspend"
	ActionReactivate Action = "reactivate"
)

// Suspends reports whether the action suspends its subject.
func (a Action) Suspends() bool { return a == ActionSuspend }

// MaxReasonLength bounds a reason, in characters, as the contract does.
const MaxReasonLength = 500

// Actor is the platform user who suspends or reactivates, as the session names
// it, with the email address it had at the time.
type Actor struct {
	PlatformUserID string `validate:"required,notblank"`
	Email          string `validate:"required,notblank"`
}

// ChangeInput asks to move one subject to the status the action names. The
// reason is the platform user's own words.
type ChangeInput struct {
	ProductID string `validate:"required,notblank"`
	SubjectID string `validate:"required,notblank"`
	Action    Action `validate:"required,oneof=suspend reactivate"`
	Reason    string `validate:"required,notblank,max=500"`
	Actor     Actor  `validate:"required"`
}

// Record is one suspend or reactivate. Records are append-only.
type Record struct {
	ID                  string
	ProductID           string
	SubjectType         SubjectType
	SubjectID           string
	Action              Action
	Reason              string
	ActorPlatformUserID string
	ActorEmail          string
	CreatedAt           time.Time
}

// NewRecord builds the record of input on subjectType, stamped at now. The stamp
// keeps microseconds, as PostgreSQL stores it, so the suspension the change
// returns equals the one every later read returns.
func NewRecord(subjectType SubjectType, input ChangeInput, now time.Time) Record {
	return Record{
		ID:                  ids.MustNew("susp"),
		ProductID:           input.ProductID,
		SubjectType:         subjectType,
		SubjectID:           input.SubjectID,
		Action:              input.Action,
		Reason:              input.Reason,
		ActorPlatformUserID: input.Actor.PlatformUserID,
		ActorEmail:          input.Actor.Email,
		CreatedAt:           now.Truncate(time.Microsecond),
	}
}

// Suspension is the suspension in force on a suspended subject: its latest
// suspend record.
type Suspension struct {
	Reason      string
	ActorEmail  string
	SuspendedAt time.Time
}

// Of returns the suspension a suspend record puts in force.
func Of(record Record) Suspension {
	return Suspension{Reason: record.Reason, ActorEmail: record.ActorEmail, SuspendedAt: record.CreatedAt}
}
