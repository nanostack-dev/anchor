package service

import (
	"context"
	"log/slog"
	"time"

	"github.com/nanostack-dev/nanostack-framework/pkg/db/transactor"
	"github.com/nanostack-dev/nanostack-framework/pkg/validate"
	"github.com/nanostack-dev/pgkit/queue"

	"anchor/internal/domain/organization"
	"anchor/internal/domain/product/user"
	"anchor/internal/domain/suspension"
	"anchor/internal/events"
	"anchor/internal/repository"
)

// SuspensionService suspends and reactivates product users and organizations
// on a platform user's decision, and reads the suspension in force for a
// response.
//
// A change locks the subject row, writes the status, appends the suspension
// record and emits the event in one transaction; a product user change also
// queues its clerk_ban_sync job there. A change to the status the subject
// already holds writes nothing (design I6).
type SuspensionService interface {
	ChangeProductUser(ctx context.Context, input suspension.ChangeInput) (user.ProductUser, error)
	ChangeOrganization(ctx context.Context, input suspension.ChangeInput) (organization.Organization, error)
	// AttachToProductUsers sets Suspension on each suspended user, in one read.
	AttachToProductUsers(ctx context.Context, productID string, users []user.ProductUser) error
	// AttachToOrganizations sets Suspension on each suspended organization, in
	// one read.
	AttachToOrganizations(ctx context.Context, productID string, organizations []organization.Organization) error
}

type suspensionService struct {
	productUsers  repository.ProductUserRepository
	organizations repository.OrganizationRepository
	records       repository.SuspensionRecordRepository
	queue         *queue.Client
	transactor    transactor.Transactor
	events        events.Emitter
	logger        *slog.Logger
}

func NewSuspensionService(
	productUsers repository.ProductUserRepository,
	organizations repository.OrganizationRepository,
	records repository.SuspensionRecordRepository,
	queueClient *queue.Client,
	tx transactor.Transactor,
	emitter events.Emitter,
	logger *slog.Logger,
) SuspensionService {
	return &suspensionService{
		productUsers:  productUsers,
		organizations: organizations,
		records:       records,
		queue:         queueClient,
		transactor:    tx,
		events:        emitter,
		logger:        logger.With(slog.String("component", "suspension_service")),
	}
}

func (s *suspensionService) ChangeProductUser(
	ctx context.Context, input suspension.ChangeInput,
) (user.ProductUser, error) {
	if err := validate.ValidateStruct(input); err != nil {
		return user.ProductUser{}, err
	}
	var changed user.ProductUser
	err := s.transactor.InTx(ctx, func(txCtx context.Context) error {
		found, err := s.productUsers.FindByProductIDAndID(
			transactor.ForNoKeyUpdate(txCtx), input.ProductID, input.SubjectID)
		if err != nil {
			return err
		}
		current, exists := found.Get()
		if !exists {
			return user.ErrProductUserNotFound
		}
		suspended := current.Status == user.ProductUserStatusSuspended
		if suspended == input.Action.Suspends() {
			changed = current
			return nil
		}
		target := user.ProductUserStatusActive
		if input.Action.Suspends() {
			target = user.ProductUserStatusSuspended
		}
		if changed, err = s.productUsers.SetStatus(txCtx, input.ProductID, input.SubjectID, target); err != nil {
			return err
		}
		record := suspension.NewRecord(suspension.SubjectProductUser, input, time.Now().UTC())
		if err = s.records.Append(txCtx, record); err != nil {
			return err
		}
		if input.Action.Suspends() {
			changed.Suspension = new(suspension.Of(record))
		}
		data := recordData(record)
		data[events.FieldProductUserID] = changed.ID
		if changed.ExternalID != nil {
			data[events.FieldExternalID] = *changed.ExternalID
		}
		if err = s.events.Emit(txCtx, events.Event{
			Type:      productUserEventType(input.Action),
			ProductID: input.ProductID,
			Data:      data,
		}); err != nil {
			return err
		}
		return EnqueueClerkBanSync(txCtx, transactor.CurrentTx(txCtx), s.queue, input.ProductID, changed.ID)
	})
	if err != nil {
		return user.ProductUser{}, err
	}
	s.logger.InfoContext(ctx, "product user suspension changed",
		slog.String("product_id", input.ProductID),
		slog.String("product_user_id", input.SubjectID),
		slog.String("action", string(input.Action)),
		slog.String("status", string(changed.Status)),
	)
	if changed.Suspension == nil {
		users := []user.ProductUser{changed}
		if err = s.AttachToProductUsers(ctx, input.ProductID, users); err != nil {
			return user.ProductUser{}, err
		}
		changed = users[0]
	}
	return changed, nil
}

func (s *suspensionService) ChangeOrganization(
	ctx context.Context, input suspension.ChangeInput,
) (organization.Organization, error) {
	if err := validate.ValidateStruct(input); err != nil {
		return organization.Organization{}, err
	}
	var changed organization.Organization
	err := s.transactor.InTx(ctx, func(txCtx context.Context) error {
		found, err := s.organizations.FindByProductAndID(
			transactor.ForNoKeyUpdate(txCtx), input.ProductID, input.SubjectID)
		if err != nil {
			return err
		}
		current, exists := found.Get()
		if !exists {
			return organization.ErrOrganizationNotFound
		}
		suspended := current.Status == organization.StatusSuspended
		if suspended == input.Action.Suspends() {
			changed = current
			return nil
		}
		target := organization.StatusActive
		if input.Action.Suspends() {
			target = organization.StatusSuspended
		}
		if changed, err = s.organizations.SetStatus(txCtx, input.ProductID, input.SubjectID, target); err != nil {
			return err
		}
		record := suspension.NewRecord(suspension.SubjectOrganization, input, time.Now().UTC())
		if err = s.records.Append(txCtx, record); err != nil {
			return err
		}
		if input.Action.Suspends() {
			changed.Suspension = new(suspension.Of(record))
		}
		data := recordData(record)
		data[events.FieldOrganizationID] = changed.ID
		return s.events.Emit(txCtx, events.Event{
			Type:      organizationEventType(input.Action),
			ProductID: input.ProductID,
			Data:      data,
		})
	})
	if err != nil {
		return organization.Organization{}, err
	}
	s.logger.InfoContext(ctx, "organization suspension changed",
		slog.String("product_id", input.ProductID),
		slog.String("organization_id", input.SubjectID),
		slog.String("action", string(input.Action)),
		slog.String("status", string(changed.Status)),
	)
	if changed.Suspension == nil {
		organizations := []organization.Organization{changed}
		if err = s.AttachToOrganizations(ctx, input.ProductID, organizations); err != nil {
			return organization.Organization{}, err
		}
		changed = organizations[0]
	}
	return changed, nil
}

func (s *suspensionService) AttachToProductUsers(
	ctx context.Context, productID string, users []user.ProductUser,
) error {
	var ids []string
	for _, u := range users {
		if u.Status == user.ProductUserStatusSuspended {
			ids = append(ids, u.ID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	latest, err := s.records.LatestSuspensions(ctx, productID, suspension.SubjectProductUser, ids)
	if err != nil {
		return err
	}
	for i := range users {
		if found, ok := latest[users[i].ID]; ok && users[i].Status == user.ProductUserStatusSuspended {
			users[i].Suspension = &found
		}
	}
	return nil
}

func (s *suspensionService) AttachToOrganizations(
	ctx context.Context, productID string, organizations []organization.Organization,
) error {
	var ids []string
	for _, o := range organizations {
		if o.Status == organization.StatusSuspended {
			ids = append(ids, o.ID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	latest, err := s.records.LatestSuspensions(ctx, productID, suspension.SubjectOrganization, ids)
	if err != nil {
		return err
	}
	for i := range organizations {
		if found, ok := latest[organizations[i].ID]; ok && organizations[i].Status == organization.StatusSuspended {
			organizations[i].Suspension = &found
		}
	}
	return nil
}

// recordData is the suspension record as event data.
func recordData(record suspension.Record) events.Data {
	return events.Data{
		events.FieldSuspensionRecordID: record.ID,
		events.FieldAction:             string(record.Action),
		events.FieldReason:             record.Reason,
		events.FieldActorEmail:         record.ActorEmail,
		events.FieldCreatedAt:          record.CreatedAt.Format(time.RFC3339Nano),
	}
}

func productUserEventType(action suspension.Action) events.Type {
	if action.Suspends() {
		return events.ProductUserSuspended
	}
	return events.ProductUserReactivated
}

func organizationEventType(action suspension.Action) events.Type {
	if action.Suspends() {
		return events.OrganizationSuspended
	}
	return events.OrganizationReactivated
}
