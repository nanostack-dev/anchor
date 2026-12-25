package source

import (
	"context"

	"github.com/nanostack-dev/nanostack-framework/db/postgres"
	"github.com/nanostack-dev/nanostack-framework/pkg/db/transactor"

	"anchor/internal/authz/fga"
	"anchor/internal/authz/model"
	dbmodel "anchor/internal/db/gen/anchor/public/model"
	"anchor/internal/db/gen/anchor/public/table"
	"anchor/internal/events"
)

// RoleGrants syncs the permissions each role holds, managed or custom: one
// grants tuple per permission, given to every user. An assignment then holds a
// permission when its assignee does and its role grants it.
type RoleGrants struct{ tables Tables }

func NewRoleGrants(tables Tables) RoleGrants { return RoleGrants{tables: tables} }

func (RoleGrants) Name() string { return "role_grants" }

func (RoleGrants) Stale(event events.Event) ([]string, error) {
	if isOneOf(event, events.ProductRoleCreated, events.ProductRoleUpdated, events.ProductRoleDeleted,
		events.OrganizationRoleCreated, events.OrganizationRoleUpdated, events.OrganizationRoleDeleted) {
		return keyOf(event, events.FieldRoleID)
	}
	return nil, nil
}

func (r RoleGrants) Keys(ctx context.Context, productID string) ([]string, error) {
	return transactor.QueryMapSlice(ctx, r.tables.db,
		table.ProductRoles.SELECT(table.ProductRoles.ID).
			WHERE(table.ProductRoles.ProductID.EQ(postgres.String(productID))).
			ORDER_BY(table.ProductRoles.ID.ASC()),
		func(row dbmodel.ProductRoles) string { return row.ID },
	).Value()
}

func (r RoleGrants) Desired(ctx context.Context, productID, roleRowID string) ([]fga.Tuple, error) {
	byRole, err := r.desired(ctx, productID, table.ProductRoleResourcePermissions.ProductRoleID.EQ(
		postgres.String(roleRowID)))
	return byRole[roleRowID], err
}

func (r RoleGrants) DesiredByKey(ctx context.Context, productID string) (map[string][]fga.Tuple, error) {
	return r.desired(ctx, productID, postgres.Bool(true))
}

// desired is what the role permissions the condition keeps grant, per role.
func (r RoleGrants) desired(
	ctx context.Context, productID string, where postgres.BoolExpression,
) (map[string][]fga.Tuple, error) {
	rows, err := transactor.Query[[]dbmodel.ProductRoleResourcePermissions](ctx, r.tables.db,
		table.ProductRoleResourcePermissions.SELECT(
			table.ProductRoleResourcePermissions.ProductRoleID, table.ProductRoleResourcePermissions.PermissionName,
		).WHERE(table.ProductRoleResourcePermissions.ProductID.EQ(postgres.String(productID)).AND(where)).
			ORDER_BY(table.ProductRoleResourcePermissions.ProductRoleID.ASC(),
				table.ProductRoleResourcePermissions.PermissionName.ASC()),
	).Value()
	if err != nil {
		return nil, err
	}
	permissions := map[string][]string{}
	for _, row := range rows {
		permissions[row.ProductRoleID] = append(permissions[row.ProductRoleID], row.PermissionName)
	}
	tuples := make(map[string][]fga.Tuple, len(permissions))
	for roleRowID, granted := range permissions {
		tuples[roleRowID] = roleGrantTuples(roleRowID, granted)
	}
	return tuples, nil
}

func (RoleGrants) Stored(ctx context.Context, store fga.Reader, roleRowID string) ([]fga.Tuple, error) {
	return store.Read(ctx, fga.Filter{Object: model.Role(roleRowID)})
}

func roleGrantTuples(roleRowID string, permissions []string) []fga.Tuple {
	tuples := make([]fga.Tuple, 0, len(permissions))
	for _, permission := range permissions {
		tuples = append(tuples, fga.Tuple{
			Object: model.Role(roleRowID), Relation: model.GrantsRelation(permission), User: model.AllUsers,
		})
	}
	return tuples
}
