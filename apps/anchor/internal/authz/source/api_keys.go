package source

import (
	"context"
	"time"

	"github.com/nanostack-dev/nanostack-framework/db/postgres"
	"github.com/nanostack-dev/nanostack-framework/pkg/db/transactor"
	"github.com/nanostack-dev/nanostack-framework/pkg/functional"

	"anchor/internal/authz/fga"
	"anchor/internal/authz/model"
	"anchor/internal/db/gen/anchor/public/table"
	orgapikey "anchor/internal/domain/organization/apikey"
	"anchor/internal/events"
)

// APIKeyGrants syncs what each Organization API key holds: the key holds
// each of its permissions on its Organization directly. Only an active,
// unexpired key holds anything. A key that expires by time leaves no event, so
// its tuples stay until the Product's next rebuild; decisions must refuse an
// expired key before they ask the store.
type APIKeyGrants struct{ tables Tables }

func NewAPIKeyGrants(tables Tables) APIKeyGrants { return APIKeyGrants{tables: tables} }

func (APIKeyGrants) Name() string { return "organization_api_keys" }

func (APIKeyGrants) Stale(event events.Event) ([]string, error) {
	if isOneOf(event, events.OrganizationAPIKeyCreated, events.OrganizationAPIKeyUpdated,
		events.OrganizationAPIKeyDeleted, events.OrganizationDeleted) {
		return keyOf(event, events.FieldOrganizationID)
	}
	return nil, nil
}

func (k APIKeyGrants) Keys(ctx context.Context, productID string) ([]string, error) {
	return k.tables.organizationIDs(ctx, productID)
}

func (k APIKeyGrants) Desired(ctx context.Context, productID, organizationID string) ([]fga.Tuple, error) {
	byOrganization, err := k.desired(ctx, productID, table.OrganizationAPIKeys.OrganizationID.EQ(
		postgres.String(organizationID)))
	return byOrganization[organizationID], err
}

func (k APIKeyGrants) DesiredByKey(ctx context.Context, productID string) (map[string][]fga.Tuple, error) {
	return k.desired(ctx, productID, postgres.Bool(true))
}

// apiKeyGrant is a permission an API key holds on its Organization.
type apiKeyGrant struct {
	OrganizationID string `alias:"api_key_grant.organization_id"`
	APIKeyID       string `alias:"api_key_grant.api_key_id"`
	Permission     string `alias:"api_key_grant.permission"`
}

// desired is what the active, unexpired keys the condition keeps hold, per
// Organization.
func (k APIKeyGrants) desired(
	ctx context.Context, productID string, where postgres.BoolExpression,
) (map[string][]fga.Tuple, error) {
	grants, err := transactor.Query[[]apiKeyGrant](ctx, k.tables.db,
		postgres.SELECT(
			table.OrganizationAPIKeys.OrganizationID.AS("api_key_grant.organization_id"),
			table.OrganizationAPIKeyPermissions.APIKeyID.AS("api_key_grant.api_key_id"),
			table.OrganizationAPIKeyPermissions.PermissionName.AS("api_key_grant.permission"),
		).FROM(table.OrganizationAPIKeyPermissions.INNER_JOIN(table.OrganizationAPIKeys,
			table.OrganizationAPIKeys.ID.EQ(table.OrganizationAPIKeyPermissions.APIKeyID))).
			WHERE(table.OrganizationAPIKeyPermissions.ProductID.EQ(postgres.String(productID)).
				AND(table.OrganizationAPIKeys.Status.EQ(postgres.String(string(orgapikey.StatusActive)))).
				AND(table.OrganizationAPIKeys.ExpiresAt.IS_NULL().
					OR(table.OrganizationAPIKeys.ExpiresAt.GT(postgres.TimestampzT(time.Now())))).
				AND(where)).
			ORDER_BY(table.OrganizationAPIKeyPermissions.APIKeyID.ASC(),
				table.OrganizationAPIKeyPermissions.PermissionName.ASC()),
	).Value()
	if err != nil {
		return nil, err
	}
	tuples := map[string][]fga.Tuple{}
	for _, g := range grants {
		tuples[g.OrganizationID] = append(tuples[g.OrganizationID], fga.Tuple{
			Object:   model.Organization(g.OrganizationID),
			Relation: model.CanRelation(g.Permission),
			User:     model.APIKey(g.APIKeyID),
		})
	}
	return tuples, nil
}

// Stored reads the Organization's object and keeps the API keys' tuples: the
// object's assignment links belong to Assignments.
func (APIKeyGrants) Stored(ctx context.Context, store fga.Reader, organizationID string) ([]fga.Tuple, error) {
	tuples, err := store.Read(ctx, fga.Filter{Object: model.Organization(organizationID)})
	if err != nil {
		return nil, err
	}
	return functional.Slice(tuples).Filter(func(t fga.Tuple) bool {
		return fga.TypeOf(t.User) == model.TypeAPIKey
	}), nil
}
