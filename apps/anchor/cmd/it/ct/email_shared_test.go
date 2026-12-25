package ct_test

import (
	"testing"

	"github.com/nanostack-dev/nanostack-framework/pkg/ids"

	itdsl "anchor/cmd/it/shared/dsl"
	"anchor/cmd/it/shared/mailpit"
)

// Email component tests go through the real chi router and oapi-codegen strict
// server, backed by a live Postgres. Delivery tests use the shared mailpit SMTP
// container. Fixtures are seeded directly via repositories; no service is injected.
type emailTestCtx struct {
	tenantID string
	product  *itdsl.ProductContext
}

func newEmailTestCtx(t *testing.T) emailTestCtx {
	t.Helper()
	state := itdsl.Given(t).
		Tenant(itdsl.TenantOpts{Alias: "t", Isolated: true}).
		Product(itdsl.ProductOpts{Alias: "p", TenantAlias: "t"}).
		Build()
	return emailTestCtx{
		tenantID: state.Tenant("t").ID,
		product:  state.Product("p"),
	}
}

func seedSMTPInstance(t *testing.T, tc emailTestCtx, mp *mailpit.Mailpit) {
	t.Helper()
	seedSMTPInstanceAt(t, tc, mp.SMTPHost, mp.SMTPPort)
}

func uniqueSlug() string {
	return "tpl-" + ids.MustNew("ct")
}
