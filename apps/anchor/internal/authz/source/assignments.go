package source

import (
	"context"
	"slices"

	"github.com/nanostack-dev/nanostack-framework/db/postgres"
	"github.com/nanostack-dev/nanostack-framework/pkg/db/transactor"
	"github.com/nanostack-dev/nanostack-framework/pkg/functional"

	"anchor/internal/authz/fga"
	"anchor/internal/authz/fgasync"
	"anchor/internal/authz/model"
	dbmodel "anchor/internal/db/gen/anchor/public/model"
	"anchor/internal/db/gen/anchor/public/table"
	"anchor/internal/events"
)

// Assignments syncs who holds which role in each Organization: one
// assignment per role held, every member holding it an assignee. A check on an
// Organization then walks its roles, a handful, not its members.
type Assignments struct{ tables Tables }

func NewAssignments(tables Tables) Assignments { return Assignments{tables: tables} }

func (Assignments) Name() string { return "organization_assignments" }

func (Assignments) Stale(event events.Event) ([]string, error) {
	switch {
	case isOneOf(event, events.MembershipCreated, events.MembershipUpdated, events.MembershipDeleted,
		events.OrganizationDeleted,
		// A deleted custom role takes its memberships with it, without events.
		events.OrganizationRoleDeleted):
		return keyOf(event, events.FieldOrganizationID)
	case isOneOf(event, events.ProductRoleDeleted, events.ProductUserDeleted):
		// Their memberships cascade away without events. The delete names the
		// Organizations they were in; one that does not costs a sync of every
		// Organization, never a stale grant.
		cascaded, named := event.Data[events.FieldCascadedOrganizationIDs]
		if !named {
			return []string{fgasync.EveryKey}, nil
		}
		return events.SplitIDs(cascaded), nil
	default:
		return nil, nil
	}
}

func (a Assignments) Keys(ctx context.Context, productID string) ([]string, error) {
	return a.tables.organizationIDs(ctx, productID)
}

func (a Assignments) Desired(ctx context.Context, productID, organizationID string) ([]fga.Tuple, error) {
	byOrganization, err := a.desired(ctx, productID, table.OrganizationMemberships.OrganizationID.EQ(
		postgres.String(organizationID)))
	return byOrganization[organizationID], err
}

func (a Assignments) DesiredByKey(ctx context.Context, productID string) (map[string][]fga.Tuple, error) {
	return a.desired(ctx, productID, postgres.Bool(true))
}

// desired is what the memberships the condition keeps imply, per Organization.
func (a Assignments) desired(
	ctx context.Context, productID string, where postgres.BoolExpression,
) (map[string][]fga.Tuple, error) {
	memberships, err := a.tables.memberships(ctx, productID, where)
	if err != nil {
		return nil, err
	}
	members := map[string][]member{}
	for _, m := range memberships {
		members[m.OrganizationID] = append(members[m.OrganizationID],
			member{productUserID: m.ProductUserID, roleRowID: *m.ProductRoleID})
	}
	tuples := make(map[string][]fga.Tuple, len(members))
	for organizationID, held := range members {
		tuples[organizationID] = assignmentTuples(organizationID, held)
	}
	return tuples, nil
}

func (Assignments) Stored(ctx context.Context, store fga.Reader, organizationID string) ([]fga.Tuple, error) {
	return storedAssignments(ctx, store, model.Organization(organizationID))
}

// storedAssignments reads the holder's assignment links, derives each one's
// role tuple from its ID, and reads its assignees.
func storedAssignments(ctx context.Context, store fga.Reader, holder string) ([]fga.Tuple, error) {
	links, err := store.Read(ctx, fga.Filter{Object: holder, Relation: model.RelationAssignment})
	if err != nil {
		return nil, err
	}
	stored := slices.Clone(links)
	for _, link := range links {
		if roleTuple, ok := assignmentRoleTuple(link.User).Get(); ok {
			stored = append(stored, roleTuple)
		}
		assignees, readErr := store.Read(ctx, fga.Filter{Object: link.User, Relation: model.RelationAssignee})
		if readErr != nil {
			return nil, readErr
		}
		stored = append(stored, assignees...)
	}
	return stored, nil
}

// member is a product user holding a role in an Organization.
type member struct {
	productUserID string
	roleRowID     string
}

func assignmentTuples(organizationID string, members []member) []fga.Tuple {
	return linkedAssignments(model.Organization(organizationID), organizationID, members)
}

// linkedAssignments is one assignment per role held on the holder, an
// Organization or a resource, linked once, with every member holding the role
// there as an assignee. holderID names the assignments: the Organization's ID
// or the resource's row ID, both prefixed KSUIDs, so the two never share one.
func linkedAssignments(holder, holderID string, members []member) []fga.Tuple {
	var tuples []fga.Tuple
	linked := map[string]bool{}
	for _, m := range members {
		assignment := model.Assignment(holderID, m.roleRowID)
		if !linked[m.roleRowID] {
			linked[m.roleRowID] = true
			tuples = append(
				tuples,
				fga.Tuple{Object: holder, Relation: model.RelationAssignment, User: assignment},
				fga.Tuple{Object: assignment, Relation: model.RelationRole, User: model.Role(m.roleRowID)},
			)
		}
		tuples = append(tuples,
			fga.Tuple{Object: assignment, Relation: model.RelationAssignee, User: model.User(m.productUserID)})
	}
	return tuples
}

// assignmentRoleTuple is the role link an assignment's ID encodes, so a sync
// can delete it without reading it.
func assignmentRoleTuple(assignment string) functional.Option[fga.Tuple] {
	parts, ok := model.ParseAssignment(assignment)
	if !ok {
		return functional.None[fga.Tuple]()
	}
	return functional.Some(
		fga.Tuple{Object: assignment, Relation: model.RelationRole, User: model.Role(parts.RoleRowID)},
	)
}

// memberships lists the Product's memberships that hold a role, among those
// the condition keeps; one without a role holds nothing the store mirrors.
func (t Tables) memberships(
	ctx context.Context, productID string, where postgres.BoolExpression,
) ([]dbmodel.OrganizationMemberships, error) {
	return transactor.Query[[]dbmodel.OrganizationMemberships](ctx, t.db,
		postgres.SELECT(table.OrganizationMemberships.OrganizationID, table.OrganizationMemberships.ProductUserID,
			table.OrganizationMemberships.ProductRoleID).
			FROM(table.OrganizationMemberships.INNER_JOIN(table.Organizations,
				table.Organizations.ID.EQ(table.OrganizationMemberships.OrganizationID))).
			WHERE(table.Organizations.ProductID.EQ(postgres.String(productID)).
				AND(table.OrganizationMemberships.ProductRoleID.IS_NOT_NULL()).
				AND(where)).
			ORDER_BY(table.OrganizationMemberships.OrganizationID.ASC(),
				table.OrganizationMemberships.ProductUserID.ASC()),
	).Value()
}

func (t Tables) organizationIDs(ctx context.Context, productID string) ([]string, error) {
	return transactor.QueryMapSlice(ctx, t.db,
		table.Organizations.SELECT(table.Organizations.ID).
			WHERE(table.Organizations.ProductID.EQ(postgres.String(productID))).
			ORDER_BY(table.Organizations.ID.ASC()),
		func(row dbmodel.Organizations) string { return row.ID },
	).Value()
}
