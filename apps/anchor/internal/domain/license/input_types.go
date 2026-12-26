package license

import (
	"time"

	"anchor/internal/searchvalid"

	"github.com/nanostack-dev/nanostack-framework/db/search"
)

// FieldDeclaration is one license field as supplied by a caller: the authored
// shape, before an ID or timestamps exist.
type FieldDeclaration struct {
	Name        string `validate:"required,notblank,max=120"`
	Type        FieldType
	Description string
	Rules       FieldRules
	// UsageShape must be set for a Limit field and absent for every other
	// type; declareFields enforces both directions. See [UsageShape].
	UsageShape *UsageShape
}

// CreateSchemaInput declares a Product's license schema for the first time.
//
// Fields may be empty: a Product is allowed to declare a schema up front and
// fill it in later, and an empty declaration is not malformed.
type CreateSchemaInput struct {
	TenantID    string `validate:"required,notblank"`
	ProductID   string `validate:"required,notblank"`
	Description string
	Fields      []FieldDeclaration `validate:"dive"`
}

// UpdateSchemaInput edits an existing schema. A nil member is left untouched;
// a non-nil Fields replaces the declaration wholesale, because a schema is a
// single statement and a partial edit has no unambiguous meaning for removals.
type UpdateSchemaInput struct {
	TenantID    string `validate:"required,notblank"`
	ProductID   string `validate:"required,notblank"`
	Description *string
	Fields      *[]FieldDeclaration `validate:"omitempty,dive"`
}

// GetSchemaInput is the request shape for reading a Product's license schema.
type GetSchemaInput struct {
	TenantID  string `validate:"required,notblank"`
	ProductID string `validate:"required,notblank"`
}

// DeleteSchemaInput is the request shape for removing a Product's license
// schema. Its fields cascade with it.
type DeleteSchemaInput struct {
	TenantID  string `validate:"required,notblank"`
	ProductID string `validate:"required,notblank"`
}

// CreateTemplateInput defines a new license template for a Product.
//
// Values may be empty only where the schema declares nothing required; the
// service decides that, because it is a property of the schema rather than of
// the request.
type CreateTemplateInput struct {
	TenantID    string `validate:"required,notblank"`
	ProductID   string `validate:"required,notblank"`
	Name        string `validate:"required,notblank,max=120"`
	Description string
	Values      TemplateValues
}

// UpdateTemplateInput edits an existing template. A nil member is left
// untouched; a non-nil Values replaces the set wholesale, because a template is
// one statement of what a tier grants and a partial edit has no unambiguous
// meaning for a field the caller dropped.
type UpdateTemplateInput struct {
	TenantID    string  `validate:"required,notblank"`
	ProductID   string  `validate:"required,notblank"`
	TemplateID  string  `validate:"required,notblank"`
	Name        *string `validate:"omitempty,notblank,max=120"`
	Description *string
	Values      *TemplateValues
}

// GetTemplateInput is the request shape for reading one license template.
type GetTemplateInput struct {
	TenantID   string `validate:"required,notblank"`
	ProductID  string `validate:"required,notblank"`
	TemplateID string `validate:"required,notblank"`
}

// ListTemplatesInput is the request shape for listing a Product's license
// templates, archived ones included. A non-nil Status narrows to one of them.
type ListTemplatesInput struct {
	TenantID  string `validate:"required,notblank"`
	ProductID string `validate:"required,notblank"`
	Status    *TemplateStatus
}

// SortFieldTemplate names a column a template search may order by.
type SortFieldTemplate string

const (
	SortFieldTemplateName      SortFieldTemplate = "name"
	SortFieldTemplateStatus    SortFieldTemplate = "status"
	SortFieldTemplateCreatedAt SortFieldTemplate = "created_at"
	SortFieldTemplateUpdatedAt SortFieldTemplate = "updated_at"
)

// SearchTemplatesFilter narrows a template search. Empty Statuses keeps every
// template, archived ones included.
type SearchTemplatesFilter struct {
	Statuses []TemplateStatus `validate:"omitempty,dive,oneof=ACTIVE ARCHIVED"`
}

// SearchTemplatesInput is the request shape for searching a Product's license
// templates.
type SearchTemplatesInput struct {
	TenantID  string                                                   `validate:"required,notblank"`
	ProductID string                                                   `validate:"required,notblank"`
	Request   search.Request[SearchTemplatesFilter, SortFieldTemplate] `validate:"required"`
}

// Validate checks the input and the sort the client named.
func (in SearchTemplatesInput) Validate() error {
	return searchvalid.ValidateRequest(in, in.Request,
		SortFieldTemplateName,
		SortFieldTemplateStatus,
		SortFieldTemplateCreatedAt,
		SortFieldTemplateUpdatedAt)
}

// ArchiveTemplateInput is the request shape for withdrawing one license
// template. The row is kept, because the Organizations licensed from it name it
// as the statement of what they were sold. See
// docs/adr/0010-license-templates-are-archived.md.
type ArchiveTemplateInput struct {
	TenantID   string `validate:"required,notblank"`
	ProductID  string `validate:"required,notblank"`
	TemplateID string `validate:"required,notblank"`
}

// DeleteTemplateInput is the request shape for removing a license template
// outright. Refused if any Organization license names it: use
// ArchiveTemplateInput once a template might have customers. See
// docs/adr/0011-unreferenced-license-template-can-be-deleted.md.
type DeleteTemplateInput struct {
	TenantID   string `validate:"required,notblank"`
	ProductID  string `validate:"required,notblank"`
	TemplateID string `validate:"required,notblank"`
}

// InstantiateLicenseInput copies a template's values onto an Organization. It is
// refused when the Organization already holds a license.
type InstantiateLicenseInput struct {
	TenantID       string `validate:"required,notblank"`
	ProductID      string `validate:"required,notblank"`
	OrganizationID string `validate:"required,notblank"`
	TemplateID     string `validate:"required,notblank"`
}

// ListLicensesByOrganizationsInput reads the licenses of many Organizations at
// once, for a caller composing them onto something else.
type ListLicensesByOrganizationsInput struct {
	TenantID        string `validate:"required,notblank"`
	ProductID       string `validate:"required,notblank"`
	OrganizationIDs []string
}

// GetLicenseInput is the request shape for reading an Organization's license,
// and for diffing it against the template it was instantiated from.
type GetLicenseInput struct {
	TenantID       string `validate:"required,notblank"`
	ProductID      string `validate:"required,notblank"`
	OrganizationID string `validate:"required,notblank"`
}

// SortFieldChange names a column a license history search may order by.
type SortFieldChange string

const (
	SortFieldChangeChangedAt SortFieldChange = "changed_at"
)

// SearchLicenseChangesFilter narrows one Organization's license history.
type SearchLicenseChangesFilter struct {
	Types         []ChangeType `validate:"omitempty,dive,oneof=INSTANTIATED ADJUSTED SET TEMPLATE_SYNCED RESET"`
	ChangedAfter  *time.Time
	ChangedBefore *time.Time
}

// SearchLicenseChangesInput searches one Organization's license history.
type SearchLicenseChangesInput struct {
	TenantID       string                                                      `validate:"required,notblank"`
	ProductID      string                                                      `validate:"required,notblank"`
	OrganizationID string                                                      `validate:"required,notblank"`
	Request        search.Request[SearchLicenseChangesFilter, SortFieldChange] `validate:"required"`
}

// Validate checks the input and the sort the client named.
func (in SearchLicenseChangesInput) Validate() error {
	return searchvalid.ValidateRequest(in, in.Request,
		SortFieldChangeChangedAt)
}

// AdjustLicenseInput adjusts one Organization's license without touching the
// template. Values are merged, not replaced — the opposite of
// [UpdateTemplateInput]. See OrganizationLicenseAdjustRequest in the contract.
type AdjustLicenseInput struct {
	TenantID       string `validate:"required,notblank"`
	ProductID      string `validate:"required,notblank"`
	OrganizationID string `validate:"required,notblank"`
	Values         TemplateValues
	// ResetFields go back to the template's value and follow it again. A field
	// cannot be in both Values and ResetFields.
	ResetFields []string
}
