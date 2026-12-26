package ct_test

import (
	"net/http"
	"testing"

	ct "github.com/nanostack-dev/anchor/clients/go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func (h licenseHandle) ResetRaw(
	values ct.LicenseTemplateValues, fields ...string,
) *ct.AdjustOrganizationLicenseResponse {
	h.t.Helper()
	resp, err := h.client.AdjustOrganizationLicenseWithResponse(
		h.t.Context(),
		h.productID,
		h.organizationID,
		ct.AdjustOrganizationLicenseJSONRequestBody{Values: values, ResetFields: &fields},
	)
	require.NoError(h.t, err)
	return resp
}

func (h licenseHandle) Reset(values ct.LicenseTemplateValues, fields ...string) ct.OrganizationLicenseResponse {
	h.t.Helper()
	resp := h.ResetRaw(values, fields...)
	require.Equal(h.t, http.StatusOK, resp.StatusCode(), string(resp.Body))
	require.NotNil(h.t, resp.JSON200)
	return *resp.JSON200
}

func resetChanges(history ct.OrganizationLicenseHistoryResponse) []ct.OrganizationLicenseChangeResponse {
	var resets []ct.OrganizationLicenseChangeResponse
	for _, change := range history.Items {
		if string(change.Type) == "RESET" {
			resets = append(resets, change)
		}
	}
	return resets
}

func TestResetOrganizationLicenseFields(t *testing.T) {
	t.Parallel()

	t.Run("A reset field takes the template's value and follows it again", func(t *testing.T) {
		t.Parallel()
		w := newLicensedWorld(t)
		w.License().Adjust(ct.LicenseTemplateValues{"flows": 800, "sso": false})

		reset := w.License().Reset(ct.LicenseTemplateValues{}, "flows")

		assertValues(t, reset.Values, templateValuesWith("sso", false))
		assert.Equal(t, []string{"sso"}, reset.AdjustedFields)
		assertValues(t, w.License().Get().Values, templateValuesWith("sso", false))

		w.Template().ReplaceValues(templateValuesWith("flows", 50))
		followed := templateValuesWith("flows", 50)
		followed["sso"] = false
		waitForLicenseValues(t, w.License(), followed)
	})

	t.Run("Resetting an adjusted field that equals the template releases it", func(t *testing.T) {
		t.Parallel()
		w := newLicensedWorld(t)
		w.License().Adjust(ct.LicenseTemplateValues{"flows": 800})
		restored := w.License().Adjust(ct.LicenseTemplateValues{"flows": validTemplateValues()["flows"]})
		require.Equal(t, []string{"flows"}, restored.AdjustedFields)

		reset := w.License().Reset(ct.LicenseTemplateValues{}, "flows")

		assert.Empty(t, reset.AdjustedFields)
		resets := resetChanges(w.License().History())
		require.Len(t, resets, 1)
		assert.EqualValues(t, 500, resets[0].OldValue)
		assert.EqualValues(t, 500, resets[0].NewValue)
	})

	t.Run("One write sets and resets fields and records each change", func(t *testing.T) {
		t.Parallel()
		w := newLicensedWorld(t)
		w.License().Adjust(ct.LicenseTemplateValues{"flows": 800})

		saved := w.License().Reset(ct.LicenseTemplateValues{"sso": false}, "flows")

		assertValues(t, saved.Values, templateValuesWith("sso", false))
		assert.Equal(t, []string{"sso"}, saved.AdjustedFields)
		history := w.License().History()
		resets := resetChanges(history)
		require.Len(t, resets, 1)
		assert.Equal(t, "flows", deref(resets[0].Field))
		assert.Equal(t, w.TemplateID(), deref(resets[0].TemplateId))
		assert.EqualValues(t, 800, resets[0].OldValue)
		assert.EqualValues(t, 500, resets[0].NewValue)
		assert.Equal(t, history.Items[0].ChangedAt, history.Items[1].ChangedAt)
	})

	t.Run("Resetting a field that already follows the template changes nothing", func(t *testing.T) {
		t.Parallel()
		w := newLicensedWorld(t)
		before := w.License().Get()

		w.License().Reset(ct.LicenseTemplateValues{}, "flows")

		assert.Equal(t, before.UpdatedAt, w.License().Get().UpdatedAt)
		assert.Empty(t, resetChanges(w.License().History()))
	})

	t.Run("A refused value saves no reset", func(t *testing.T) {
		t.Parallel()
		w := newLicensedWorld(t)
		w.License().Adjust(ct.LicenseTemplateValues{"flows": 800})

		resp := w.License().ResetRaw(ct.LicenseTemplateValues{"sso": "yes"}, "flows")

		require.Equal(t, http.StatusBadRequest, resp.StatusCode(), string(resp.Body))
		assertFieldError(t, resp.JSON400.Errors, "LICENSE_VALUE_INVALID", "sso", "type")
		held := w.License().Get()
		assertValues(t, held.Values, templateValuesWith("flows", 800))
		assert.Equal(t, []string{"flows"}, held.AdjustedFields)
	})

	t.Run("The API refuses a field that is both set and reset", func(t *testing.T) {
		t.Parallel()
		w := newLicensedWorld(t)
		before := w.License().Get()

		resp := w.License().ResetRaw(ct.LicenseTemplateValues{"flows": 900}, "flows")

		require.Equal(t, http.StatusBadRequest, resp.StatusCode(), string(resp.Body))
		assertFieldError(t, resp.JSON400.Errors, "LICENSE_FIELD_SET_AND_RESET", "flows", "")
		assert.Equal(t, before, w.License().Get())
	})

	t.Run("The API refuses to reset a field the template does not set", func(t *testing.T) {
		t.Parallel()
		w := newLicensedWorld(t)
		before := w.License().Get()

		resp := w.License().ResetRaw(ct.LicenseTemplateValues{"flows": 900}, "seats")

		require.Equal(t, http.StatusBadRequest, resp.StatusCode(), string(resp.Body))
		assertFieldError(t, resp.JSON400.Errors, "LICENSE_FIELD_NOT_IN_TEMPLATE", "seats", "")
		assert.Equal(t, before, w.License().Get())
	})

	t.Run("A reset works after the template is archived", func(t *testing.T) {
		t.Parallel()
		w := newLicensedWorld(t)
		w.License().Adjust(ct.LicenseTemplateValues{"flows": 800})
		w.Template().Archive()

		reset := w.License().Reset(ct.LicenseTemplateValues{}, "flows")

		assertValues(t, reset.Values, validTemplateValues())
	})

	t.Run("One save that sets and resets emits the license updated event", func(t *testing.T) {
		t.Parallel()
		w := newLicensedWorld(t)
		w.License().Adjust(ct.LicenseTemplateValues{"flows": 800})
		sink := w.product.CaptureEvents()

		w.License().Reset(ct.LicenseTemplateValues{"sso": false}, "flows")

		sink.WaitFor("organization.license.updated", map[string]string{
			"organization_id": w.OrganizationID(),
		})
	})
}
