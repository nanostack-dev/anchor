package license

import (
	"maps"
	"slices"
	"time"

	"github.com/nanostack-dev/nanostack-framework/pkg/functional"
	"github.com/nanostack-dev/nanostack-framework/pkg/ids"
)

// OrganizationLicense is one Organization's own copy of a [Template]'s values.
// An Organization has at most one. The copy follows its template except on
// AdjustedFields (docs/adr/0018-license-follows-its-template.md).
type OrganizationLicense struct {
	ID               string
	PlatformTenantID string
	ProductID        string
	OrganizationID   string
	TemplateID       string
	InstantiatedAt   time.Time
	Values           TemplateValues
	AdjustedFields   []string
	CreatedAt        time.Time
	UpdatedAt        time.Time
}

// GenerateID sets the license's ID to a new prefixed KSUID.
func (l *OrganizationLicense) GenerateID() {
	l.ID = ids.MustNew("lic")
}

// OrganizationLicenseDiff is how one Organization's license differs from the
// template it was instantiated from, license field by license field.
type OrganizationLicenseDiff struct {
	OrganizationID string
	TemplateID     string
	Differences    []FieldDifference
}

// AdjustedValues returns Values with in merged over it. No key can be removed
// this way, which is the point — every license field its schema declares must
// stay set. See docs/adr/0009-every-license-field-is-mandatory.md.
func (l *OrganizationLicense) AdjustedValues(in TemplateValues) TemplateValues {
	adjusted := make(TemplateValues, len(l.Values)+len(in))
	maps.Copy(adjusted, l.Values)
	maps.Copy(adjusted, in)
	return adjusted
}

func (l *OrganizationLicense) RecordAdjustedFields(fieldNames []string) {
	l.AdjustedFields = functional.Sorted(functional.Distinct(functional.Slice(l.AdjustedFields).Concat(fieldNames)))
}

// ResetFields gives each named field the template's value and drops it from
// AdjustedFields, so it follows the template again. It returns one change per
// field that was adjusted or whose value moved. Every name must be set by
// template.
func (l *OrganizationLicense) ResetFields(
	template TemplateValues, fieldNames []string, changedAt time.Time,
) []OrganizationLicenseChange {
	values := maps.Clone(l.Values)
	if values == nil {
		values = TemplateValues{}
	}
	previous := l.Values
	l.Values = values

	var changes []OrganizationLicenseChange
	for _, name := range functional.Sorted(functional.Distinct(functional.Slice(fieldNames))) {
		oldValue := previous[name]
		values[name] = template[name]
		if !slices.Contains(l.AdjustedFields, name) && valuesEqual(oldValue, values[name]) {
			continue
		}
		changes = append(changes, newResetChange(*l, name, oldValue, changedAt))
	}

	l.AdjustedFields = functional.Slice(l.AdjustedFields).Filter(func(name string) bool {
		return !slices.Contains(fieldNames, name)
	})
	return changes
}

func (l *OrganizationLicense) SyncedValues(template TemplateValues) TemplateValues {
	synced := make(TemplateValues, len(template))
	maps.Copy(synced, template)
	for _, name := range l.AdjustedFields {
		heldValue, isHeld := l.Values[name]
		if !isHeld {
			continue
		}
		if _, declared := template[name]; declared {
			synced[name] = heldValue
		}
	}
	return synced
}
