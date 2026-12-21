package organization

import (
	"encoding/json"
	"time"

	"github.com/nanostack-dev/nanostack-framework/pkg/ids"

	"anchor/internal/domain/license"
	"anchor/internal/domain/suspension"
)

// Status says whether the organization may act. It is stored and returned in
// the contract's spelling: the OrganizationStatus enum in cmd/http/openapi.yaml.
type Status string

const (
	StatusActive    Status = "active"
	StatusSuspended Status = "suspended"
)

// Valid reports whether s is a status of the contract enum.
func (s Status) Valid() bool { return s == StatusActive || s == StatusSuspended }

// StatusOf returns the status a stored value names. A value outside the enum
// is an invariant only Anchor could break; it reads as active, the column's
// default.
func StatusOf(value string) Status {
	if status := Status(value); status.Valid() {
		return status
	}
	return StatusActive
}

type Organization struct {
	ID          string
	ProductID   string
	Name        string
	Description *string
	// MetadataJSON holds the caller-supplied key-value metadata as raw JSON.
	// Nil means the organization has no metadata stored.
	MetadataJSON json.RawMessage
	// Status changes only through a suspend or reactivate, never through an
	// update: Update leaves the column alone.
	Status Status
	// Suspension is the suspension in force while Status is suspended. It is
	// set on the reads that attach it; nil otherwise.
	Suspension *suspension.Suspension
	// License is set only when the caller asked for it — on create, and on a
	// read including [IncludeLicense]. Nil otherwise, which says nothing about
	// whether the organization holds one.
	License   *license.OrganizationLicense
	CreatedAt time.Time
	UpdatedAt time.Time
}

// GenerateID sets the organization's ID to a new prefixed KSUID.
func (o *Organization) GenerateID() {
	o.ID = ids.MustNew("org")
}
