package ct_test

import (
	"net/http"
	"testing"

	ct "github.com/nanostack-dev/anchor/clients/go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGetOrganizationLicense(t *testing.T) {
	t.Parallel()
	t.Run("The API reads the effective license in one call", func(t *testing.T) {
		w := newLicensedWorld(t)

		organizationLicense := w.License().Get()

		// One call answers "what is this customer allowed": every license field,
		// its value, and where the values came from.
		assert.Equal(t, w.OrganizationID(), organizationLicense.OrganizationId)
		assert.Equal(t, w.TemplateID(), organizationLicense.TemplateId)
		assert.NotZero(t, organizationLicense.InstantiatedAt)
		assertValues(t, organizationLicense.Values, validTemplateValues())

		// It also answers "and how much have they used": one usage entry for
		// the schema's one limit field, nothing having been reported yet.
		usage := requireFieldUsage(t, organizationLicense)
		assert.Equal(t, ct.Stale, usage.Status)
		assert.Nil(t, usage.Usage)
		assert.Nil(t, usage.LastReportedAt)
		assert.InDelta(t, 500.0, usage.Limit, 0)
	})

	t.Run("The API returns 404 when the organization has no license", func(t *testing.T) {
		w := newLicenseWorld(t)

		resp := w.License().GetRaw()
		assert.Equal(t, http.StatusNotFound, resp.StatusCode(), string(resp.Body))
	})

	t.Run("The API returns 404 when the product has no organization with that identifier", func(t *testing.T) {
		w := newLicensedWorld(t)

		resp := w.License().For(missingOrganizationID()).GetRaw()
		assert.Equal(t, http.StatusNotFound, resp.StatusCode(), string(resp.Body))
	})

	t.Run("The API returns 404 for the license of an organization deleted after a read", func(t *testing.T) {
		w := newLicensedWorld(t)
		w.License().Get() // the read caches the license

		w.DeleteOrganization()

		resp := w.License().GetRaw()
		assert.Equal(t, http.StatusNotFound, resp.StatusCode(), string(resp.Body))
	})

	t.Run("The API does not read another product's license", func(t *testing.T) {
		first := newLicensedWorld(t)
		second := newLicenseWorld(t)

		resp := second.License().For(first.OrganizationID()).GetRaw()
		require.Equal(t, http.StatusNotFound, resp.StatusCode(), string(resp.Body))
	})
}
