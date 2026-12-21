package anchorsdk

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"
)

const (
	eventTypeOrganizationCreated              = "organization.created"
	eventTypeOrganizationUpdated              = "organization.updated"
	eventTypeOrganizationDeleted              = "organization.deleted"
	eventTypeOrganizationSuspended            = "organization.suspended"
	eventTypeOrganizationReactivated          = "organization.reactivated"
	eventTypeMembershipCreated                = "organization.membership.created"
	eventTypeMembershipUpdated                = "organization.membership.updated"
	eventTypeMembershipDeleted                = "organization.membership.deleted"
	eventTypeOrganizationInvitationCreated    = "organization.invitation.created"
	eventTypeOrganizationInvitationUpdated    = "organization.invitation.updated"
	eventTypeOrganizationInvitationDeleted    = "organization.invitation.deleted"
	eventTypeOrganizationInvitationAccepted   = "organization.invitation.accepted"
	eventTypeOrganizationAPIKeyCreated        = "organization.api_key.created"
	eventTypeOrganizationAPIKeyUpdated        = "organization.api_key.updated"
	eventTypeOrganizationAPIKeyDeleted        = "organization.api_key.deleted"
	eventTypeProductUserCreated               = "product_user.created"
	eventTypeProductUserUpdated               = "product_user.updated"
	eventTypeProductUserDeleted               = "product_user.deleted"
	eventTypeProductUserSuspended             = "product_user.suspended"
	eventTypeProductUserReactivated           = "product_user.reactivated"
	eventTypeOrganizationLicenseUpdated       = "organization.license.updated"
	eventTypeProductRoleCreated               = "product.role.created"
	eventTypeProductRoleUpdated               = "product.role.updated"
	eventTypeProductRoleDeleted               = "product.role.deleted"
	eventTypeProductResourcePermissionCreated = "product.resource_permission.created"
	eventTypeProductResourcePermissionUpdated = "product.resource_permission.updated"
	eventTypeProductResourcePermissionDeleted = "product.resource_permission.deleted"
	eventTypeProductResourceTypeCreated       = "product.resource_type.created"
	eventTypeProductResourceTypeUpdated       = "product.resource_type.updated"
	eventTypeProductResourceTypeDeleted       = "product.resource_type.deleted"

	maxWebhookBodyBytes = 1 << 20
)

var (
	ErrWebhookSecret    = errors.New("anchorsdk: invalid webhook signing secret")
	ErrWebhookSignature = errors.New("anchorsdk: webhook signature verification failed")
	ErrWebhookPayload   = errors.New("anchorsdk: webhook payload is not a product event")
)

// Event is one Standard Webhooks product event after signature verification.
type Event struct {
	ID        string
	Type      string
	Timestamp time.Time
	Data      json.RawMessage
}

// Field returns a thin-id field from Data, or empty when the key is absent.
func (e Event) Field(key string) string {
	var fields map[string]string
	if err := json.Unmarshal(e.Data, &fields); err != nil {
		return ""
	}
	return fields[key]
}

type OrganizationCreated struct {
	OrganizationID string `json:"organization_id"`
}

type OrganizationUpdated struct {
	OrganizationID string `json:"organization_id"`
}

type OrganizationDeleted struct {
	OrganizationID string `json:"organization_id"`
}

type MembershipCreated struct {
	OrganizationID string `json:"organization_id"`
	ProductUserID  string `json:"product_user_id"`
}

type MembershipUpdated struct {
	OrganizationID string `json:"organization_id"`
	ProductUserID  string `json:"product_user_id"`
}

type MembershipDeleted struct {
	OrganizationID string `json:"organization_id"`
	ProductUserID  string `json:"product_user_id"`
}

type OrganizationInvitationCreated struct {
	OrganizationID string `json:"organization_id"`
	InvitationID   string `json:"invitation_id"`
}

type OrganizationInvitationUpdated struct {
	OrganizationID string `json:"organization_id"`
	InvitationID   string `json:"invitation_id"`
}

type OrganizationInvitationDeleted struct {
	OrganizationID string `json:"organization_id"`
	InvitationID   string `json:"invitation_id"`
}

type OrganizationInvitationAccepted struct {
	OrganizationID string `json:"organization_id"`
	InvitationID   string `json:"invitation_id"`
	ProductUserID  string `json:"product_user_id"`
}

type OrganizationAPIKeyCreated struct {
	OrganizationID string `json:"organization_id"`
	APIKeyID       string `json:"api_key_id"`
}

type OrganizationAPIKeyUpdated struct {
	OrganizationID string `json:"organization_id"`
	APIKeyID       string `json:"api_key_id"`
}

type OrganizationAPIKeyDeleted struct {
	OrganizationID string `json:"organization_id"`
	APIKeyID       string `json:"api_key_id"`
}

type ProductUserCreated struct {
	ProductUserID string `json:"product_user_id"`
}

type ProductUserUpdated struct {
	ProductUserID string `json:"product_user_id"`
}

type ProductUserDeleted struct {
	ProductUserID string `json:"product_user_id"`
}

type OrganizationLicenseUpdated struct {
	OrganizationID string `json:"organization_id"`
}

// SuspensionChange is the suspension record a suspend or reactivate event
// reports: who changed the status, why and when.
type SuspensionChange struct {
	SuspensionRecordID string    `json:"suspension_record_id"`
	Reason             string    `json:"reason"`
	ActorEmail         string    `json:"actor_email"`
	CreatedAt          time.Time `json:"created_at"`
}

// OrganizationSuspended reports that a platform user suspended the
// organization: Anchor denies its members and API keys every action with
// ORGANIZATION_SUSPENDED until it is reactivated.
type OrganizationSuspended struct {
	OrganizationID string `json:"organization_id"`
	SuspensionChange
}

// OrganizationReactivated reports that a platform user lifted the
// organization's suspension.
type OrganizationReactivated struct {
	OrganizationID string `json:"organization_id"`
	SuspensionChange
}

// ProductUserSuspended reports that a platform user suspended the product
// user: Anchor denies it every action with SUBJECT_SUSPENDED until it is
// reactivated. ExternalID is empty when the user has none.
type ProductUserSuspended struct {
	ProductUserID string `json:"product_user_id"`
	ExternalID    string `json:"external_id,omitempty"`
	SuspensionChange
}

// ProductUserReactivated reports that a platform user lifted the product
// user's suspension. ExternalID is empty when the user has none.
type ProductUserReactivated struct {
	ProductUserID string `json:"product_user_id"`
	ExternalID    string `json:"external_id,omitempty"`
	SuspensionChange
}

type ProductRoleCreated struct {
	RoleID string `json:"role_id"`
}

type ProductRoleUpdated struct {
	RoleID string `json:"role_id"`
}

type ProductRoleDeleted struct {
	RoleID string `json:"role_id"`
}

type ProductResourcePermissionCreated struct {
	PermissionName string `json:"permission_name"`
}

type ProductResourcePermissionUpdated struct {
	PermissionName string `json:"permission_name"`
}

type ProductResourcePermissionDeleted struct {
	PermissionName string `json:"permission_name"`
}

// ProductResourceType names the type an event is about by ID and by slug.
type ProductResourceType struct {
	ResourceTypeID string `json:"resource_type_id"`
	ResourceType   string `json:"resource_type"`
}

type ProductResourceTypeCreated ProductResourceType

type ProductResourceTypeUpdated ProductResourceType

type ProductResourceTypeDeleted ProductResourceType

type eventEnvelope struct {
	Type      string          `json:"type"`
	Timestamp string          `json:"timestamp"`
	Data      json.RawMessage `json:"data"`
}

// EventTypes is the product-event catalog a subscriber can handle.
func EventTypes() []string {
	return []string{
		eventTypeOrganizationCreated,
		eventTypeOrganizationUpdated,
		eventTypeOrganizationDeleted,
		eventTypeOrganizationSuspended,
		eventTypeOrganizationReactivated,
		eventTypeMembershipCreated,
		eventTypeMembershipUpdated,
		eventTypeMembershipDeleted,
		eventTypeOrganizationInvitationCreated,
		eventTypeOrganizationInvitationUpdated,
		eventTypeOrganizationInvitationDeleted,
		eventTypeOrganizationInvitationAccepted,
		eventTypeOrganizationAPIKeyCreated,
		eventTypeOrganizationAPIKeyUpdated,
		eventTypeOrganizationAPIKeyDeleted,
		eventTypeProductUserCreated,
		eventTypeProductUserUpdated,
		eventTypeProductUserDeleted,
		eventTypeProductUserSuspended,
		eventTypeProductUserReactivated,
		eventTypeOrganizationLicenseUpdated,
		eventTypeProductRoleCreated,
		eventTypeProductRoleUpdated,
		eventTypeProductRoleDeleted,
		eventTypeProductResourcePermissionCreated,
		eventTypeProductResourcePermissionUpdated,
		eventTypeProductResourcePermissionDeleted,
		eventTypeProductResourceTypeCreated,
		eventTypeProductResourceTypeUpdated,
		eventTypeProductResourceTypeDeleted,
	}
}

// WebhookHandler verifies Standard Webhooks signatures and dispatches typed
// product events. It is an [http.Handler].
//
//	h, err := anchorsdk.Events(os.Getenv("ANCHOR_WEBHOOK_SECRET"))
//	h.OrganizationCreated(func(ctx context.Context, e anchorsdk.OrganizationCreated) error {
//	    return syncOrg(ctx, e.OrganizationID)
//	})
//	http.Handle("/webhooks/anchor", h)
type WebhookHandler struct {
	secret []byte

	onAny                              []func(context.Context, Event) error
	onOrganizationCreated              []func(context.Context, OrganizationCreated) error
	onOrganizationUpdated              []func(context.Context, OrganizationUpdated) error
	onOrganizationDeleted              []func(context.Context, OrganizationDeleted) error
	onOrganizationSuspended            []func(context.Context, OrganizationSuspended) error
	onOrganizationReactivated          []func(context.Context, OrganizationReactivated) error
	onMembershipCreated                []func(context.Context, MembershipCreated) error
	onMembershipUpdated                []func(context.Context, MembershipUpdated) error
	onMembershipDeleted                []func(context.Context, MembershipDeleted) error
	onOrganizationInvitationCreated    []func(context.Context, OrganizationInvitationCreated) error
	onOrganizationInvitationUpdated    []func(context.Context, OrganizationInvitationUpdated) error
	onOrganizationInvitationDeleted    []func(context.Context, OrganizationInvitationDeleted) error
	onOrganizationInvitationAccepted   []func(context.Context, OrganizationInvitationAccepted) error
	onOrganizationAPIKeyCreated        []func(context.Context, OrganizationAPIKeyCreated) error
	onOrganizationAPIKeyUpdated        []func(context.Context, OrganizationAPIKeyUpdated) error
	onOrganizationAPIKeyDeleted        []func(context.Context, OrganizationAPIKeyDeleted) error
	onProductUserCreated               []func(context.Context, ProductUserCreated) error
	onProductUserUpdated               []func(context.Context, ProductUserUpdated) error
	onProductUserDeleted               []func(context.Context, ProductUserDeleted) error
	onProductUserSuspended             []func(context.Context, ProductUserSuspended) error
	onProductUserReactivated           []func(context.Context, ProductUserReactivated) error
	onOrganizationLicenseUpdated       []func(context.Context, OrganizationLicenseUpdated) error
	onProductRoleCreated               []func(context.Context, ProductRoleCreated) error
	onProductRoleUpdated               []func(context.Context, ProductRoleUpdated) error
	onProductRoleDeleted               []func(context.Context, ProductRoleDeleted) error
	onProductResourcePermissionCreated []func(context.Context, ProductResourcePermissionCreated) error
	onProductResourcePermissionUpdated []func(context.Context, ProductResourcePermissionUpdated) error
	onProductResourcePermissionDeleted []func(context.Context, ProductResourcePermissionDeleted) error
	onProductResourceTypeCreated       []func(context.Context, ProductResourceTypeCreated) error
	onProductResourceTypeUpdated       []func(context.Context, ProductResourceTypeUpdated) error
	onProductResourceTypeDeleted       []func(context.Context, ProductResourceTypeDeleted) error
}

// Events builds a [WebhookHandler] for the product signing secret (`whsec_...`).
func Events(signingSecret string) (*WebhookHandler, error) {
	return NewWebhookHandler(signingSecret)
}

// NewWebhookHandler is [Events].
func NewWebhookHandler(signingSecret string) (*WebhookHandler, error) {
	key, err := decodeSigningSecret(signingSecret)
	if err != nil {
		return nil, err
	}
	return &WebhookHandler{secret: key}, nil
}

func (h *WebhookHandler) OnAny(fn func(context.Context, Event) error) *WebhookHandler {
	h.onAny = append(h.onAny, fn)
	return h
}

func (h *WebhookHandler) OrganizationCreated(fn func(context.Context, OrganizationCreated) error) *WebhookHandler {
	h.onOrganizationCreated = append(h.onOrganizationCreated, fn)
	return h
}

func (h *WebhookHandler) OrganizationUpdated(fn func(context.Context, OrganizationUpdated) error) *WebhookHandler {
	h.onOrganizationUpdated = append(h.onOrganizationUpdated, fn)
	return h
}

func (h *WebhookHandler) OrganizationDeleted(fn func(context.Context, OrganizationDeleted) error) *WebhookHandler {
	h.onOrganizationDeleted = append(h.onOrganizationDeleted, fn)
	return h
}

func (h *WebhookHandler) OrganizationSuspended(
	fn func(context.Context, OrganizationSuspended) error,
) *WebhookHandler {
	h.onOrganizationSuspended = append(h.onOrganizationSuspended, fn)
	return h
}

func (h *WebhookHandler) OrganizationReactivated(
	fn func(context.Context, OrganizationReactivated) error,
) *WebhookHandler {
	h.onOrganizationReactivated = append(h.onOrganizationReactivated, fn)
	return h
}

func (h *WebhookHandler) MembershipCreated(fn func(context.Context, MembershipCreated) error) *WebhookHandler {
	h.onMembershipCreated = append(h.onMembershipCreated, fn)
	return h
}

func (h *WebhookHandler) MembershipUpdated(fn func(context.Context, MembershipUpdated) error) *WebhookHandler {
	h.onMembershipUpdated = append(h.onMembershipUpdated, fn)
	return h
}

func (h *WebhookHandler) MembershipDeleted(fn func(context.Context, MembershipDeleted) error) *WebhookHandler {
	h.onMembershipDeleted = append(h.onMembershipDeleted, fn)
	return h
}

func (h *WebhookHandler) OrganizationInvitationCreated(
	fn func(context.Context, OrganizationInvitationCreated) error,
) *WebhookHandler {
	h.onOrganizationInvitationCreated = append(h.onOrganizationInvitationCreated, fn)
	return h
}

func (h *WebhookHandler) OrganizationInvitationUpdated(
	fn func(context.Context, OrganizationInvitationUpdated) error,
) *WebhookHandler {
	h.onOrganizationInvitationUpdated = append(h.onOrganizationInvitationUpdated, fn)
	return h
}

func (h *WebhookHandler) OrganizationInvitationDeleted(
	fn func(context.Context, OrganizationInvitationDeleted) error,
) *WebhookHandler {
	h.onOrganizationInvitationDeleted = append(h.onOrganizationInvitationDeleted, fn)
	return h
}

func (h *WebhookHandler) OrganizationInvitationAccepted(
	fn func(context.Context, OrganizationInvitationAccepted) error,
) *WebhookHandler {
	h.onOrganizationInvitationAccepted = append(h.onOrganizationInvitationAccepted, fn)
	return h
}

func (h *WebhookHandler) OrganizationAPIKeyCreated(
	fn func(context.Context, OrganizationAPIKeyCreated) error,
) *WebhookHandler {
	h.onOrganizationAPIKeyCreated = append(h.onOrganizationAPIKeyCreated, fn)
	return h
}

func (h *WebhookHandler) OrganizationAPIKeyUpdated(
	fn func(context.Context, OrganizationAPIKeyUpdated) error,
) *WebhookHandler {
	h.onOrganizationAPIKeyUpdated = append(h.onOrganizationAPIKeyUpdated, fn)
	return h
}

func (h *WebhookHandler) OrganizationAPIKeyDeleted(
	fn func(context.Context, OrganizationAPIKeyDeleted) error,
) *WebhookHandler {
	h.onOrganizationAPIKeyDeleted = append(h.onOrganizationAPIKeyDeleted, fn)
	return h
}

func (h *WebhookHandler) ProductUserCreated(fn func(context.Context, ProductUserCreated) error) *WebhookHandler {
	h.onProductUserCreated = append(h.onProductUserCreated, fn)
	return h
}

func (h *WebhookHandler) ProductUserUpdated(fn func(context.Context, ProductUserUpdated) error) *WebhookHandler {
	h.onProductUserUpdated = append(h.onProductUserUpdated, fn)
	return h
}

func (h *WebhookHandler) ProductUserDeleted(fn func(context.Context, ProductUserDeleted) error) *WebhookHandler {
	h.onProductUserDeleted = append(h.onProductUserDeleted, fn)
	return h
}

func (h *WebhookHandler) ProductUserSuspended(
	fn func(context.Context, ProductUserSuspended) error,
) *WebhookHandler {
	h.onProductUserSuspended = append(h.onProductUserSuspended, fn)
	return h
}

func (h *WebhookHandler) ProductUserReactivated(
	fn func(context.Context, ProductUserReactivated) error,
) *WebhookHandler {
	h.onProductUserReactivated = append(h.onProductUserReactivated, fn)
	return h
}

func (h *WebhookHandler) OrganizationLicenseUpdated(
	fn func(context.Context, OrganizationLicenseUpdated) error,
) *WebhookHandler {
	h.onOrganizationLicenseUpdated = append(h.onOrganizationLicenseUpdated, fn)
	return h
}

func (h *WebhookHandler) ProductRoleCreated(fn func(context.Context, ProductRoleCreated) error) *WebhookHandler {
	h.onProductRoleCreated = append(h.onProductRoleCreated, fn)
	return h
}

func (h *WebhookHandler) ProductRoleUpdated(fn func(context.Context, ProductRoleUpdated) error) *WebhookHandler {
	h.onProductRoleUpdated = append(h.onProductRoleUpdated, fn)
	return h
}

func (h *WebhookHandler) ProductRoleDeleted(fn func(context.Context, ProductRoleDeleted) error) *WebhookHandler {
	h.onProductRoleDeleted = append(h.onProductRoleDeleted, fn)
	return h
}

func (h *WebhookHandler) ProductResourcePermissionCreated(
	fn func(context.Context, ProductResourcePermissionCreated) error,
) *WebhookHandler {
	h.onProductResourcePermissionCreated = append(h.onProductResourcePermissionCreated, fn)
	return h
}

func (h *WebhookHandler) ProductResourcePermissionUpdated(
	fn func(context.Context, ProductResourcePermissionUpdated) error,
) *WebhookHandler {
	h.onProductResourcePermissionUpdated = append(h.onProductResourcePermissionUpdated, fn)
	return h
}

func (h *WebhookHandler) ProductResourcePermissionDeleted(
	fn func(context.Context, ProductResourcePermissionDeleted) error,
) *WebhookHandler {
	h.onProductResourcePermissionDeleted = append(h.onProductResourcePermissionDeleted, fn)
	return h
}

func (h *WebhookHandler) ProductResourceTypeCreated(
	fn func(context.Context, ProductResourceTypeCreated) error,
) *WebhookHandler {
	h.onProductResourceTypeCreated = append(h.onProductResourceTypeCreated, fn)
	return h
}

func (h *WebhookHandler) ProductResourceTypeUpdated(
	fn func(context.Context, ProductResourceTypeUpdated) error,
) *WebhookHandler {
	h.onProductResourceTypeUpdated = append(h.onProductResourceTypeUpdated, fn)
	return h
}

func (h *WebhookHandler) ProductResourceTypeDeleted(
	fn func(context.Context, ProductResourceTypeDeleted) error,
) *WebhookHandler {
	h.onProductResourceTypeDeleted = append(h.onProductResourceTypeDeleted, fn)
	return h
}

func (h *WebhookHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, maxWebhookBodyBytes+1))
	if err != nil {
		http.Error(w, "failed to read body", http.StatusBadRequest)
		return
	}
	if len(body) > maxWebhookBodyBytes {
		http.Error(w, "payload too large", http.StatusRequestEntityTooLarge)
		return
	}
	msgID, err := verifySignature(h.secret, r.Header, body)
	if err != nil {
		http.Error(w, "invalid signature", http.StatusBadRequest)
		return
	}
	event, err := decodeEvent(msgID, body)
	if err != nil {
		http.Error(w, "invalid payload", http.StatusBadRequest)
		return
	}
	if dispatchErr := h.dispatch(r.Context(), event); dispatchErr != nil {
		http.Error(w, "handler failed", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusOK)
}

func decodeEvent(msgID string, body []byte) (Event, error) {
	var envelope eventEnvelope
	if err := json.Unmarshal(body, &envelope); err != nil {
		return Event{}, fmt.Errorf("%w: %w", ErrWebhookPayload, err)
	}
	if envelope.Type == "" {
		return Event{}, ErrWebhookPayload
	}
	timestamp, err := time.Parse(time.RFC3339Nano, envelope.Timestamp)
	if err != nil {
		timestamp, err = time.Parse(time.RFC3339, envelope.Timestamp)
		if err != nil {
			return Event{}, fmt.Errorf("%w: timestamp", ErrWebhookPayload)
		}
	}
	return Event{
		ID:        msgID,
		Type:      envelope.Type,
		Timestamp: timestamp,
		Data:      envelope.Data,
	}, nil
}

func (h *WebhookHandler) dispatch(ctx context.Context, event Event) error {
	for _, fn := range h.onAny {
		if err := fn(ctx, event); err != nil {
			return err
		}
	}
	switch event.Type {
	case eventTypeOrganizationCreated:
		return dispatchTyped(ctx, event.Data, h.onOrganizationCreated)
	case eventTypeOrganizationUpdated:
		return dispatchTyped(ctx, event.Data, h.onOrganizationUpdated)
	case eventTypeOrganizationDeleted:
		return dispatchTyped(ctx, event.Data, h.onOrganizationDeleted)
	case eventTypeOrganizationSuspended:
		return dispatchTyped(ctx, event.Data, h.onOrganizationSuspended)
	case eventTypeOrganizationReactivated:
		return dispatchTyped(ctx, event.Data, h.onOrganizationReactivated)
	case eventTypeMembershipCreated:
		return dispatchTyped(ctx, event.Data, h.onMembershipCreated)
	case eventTypeMembershipUpdated:
		return dispatchTyped(ctx, event.Data, h.onMembershipUpdated)
	case eventTypeMembershipDeleted:
		return dispatchTyped(ctx, event.Data, h.onMembershipDeleted)
	case eventTypeOrganizationInvitationCreated:
		return dispatchTyped(ctx, event.Data, h.onOrganizationInvitationCreated)
	case eventTypeOrganizationInvitationUpdated:
		return dispatchTyped(ctx, event.Data, h.onOrganizationInvitationUpdated)
	case eventTypeOrganizationInvitationDeleted:
		return dispatchTyped(ctx, event.Data, h.onOrganizationInvitationDeleted)
	case eventTypeOrganizationInvitationAccepted:
		return dispatchTyped(ctx, event.Data, h.onOrganizationInvitationAccepted)
	case eventTypeOrganizationAPIKeyCreated:
		return dispatchTyped(ctx, event.Data, h.onOrganizationAPIKeyCreated)
	case eventTypeOrganizationAPIKeyUpdated:
		return dispatchTyped(ctx, event.Data, h.onOrganizationAPIKeyUpdated)
	case eventTypeOrganizationAPIKeyDeleted:
		return dispatchTyped(ctx, event.Data, h.onOrganizationAPIKeyDeleted)
	case eventTypeProductUserCreated:
		return dispatchTyped(ctx, event.Data, h.onProductUserCreated)
	case eventTypeProductUserUpdated:
		return dispatchTyped(ctx, event.Data, h.onProductUserUpdated)
	case eventTypeProductUserDeleted:
		return dispatchTyped(ctx, event.Data, h.onProductUserDeleted)
	case eventTypeProductUserSuspended:
		return dispatchTyped(ctx, event.Data, h.onProductUserSuspended)
	case eventTypeProductUserReactivated:
		return dispatchTyped(ctx, event.Data, h.onProductUserReactivated)
	case eventTypeOrganizationLicenseUpdated:
		return dispatchTyped(ctx, event.Data, h.onOrganizationLicenseUpdated)
	case eventTypeProductRoleCreated:
		return dispatchTyped(ctx, event.Data, h.onProductRoleCreated)
	case eventTypeProductRoleUpdated:
		return dispatchTyped(ctx, event.Data, h.onProductRoleUpdated)
	case eventTypeProductRoleDeleted:
		return dispatchTyped(ctx, event.Data, h.onProductRoleDeleted)
	case eventTypeProductResourcePermissionCreated:
		return dispatchTyped(ctx, event.Data, h.onProductResourcePermissionCreated)
	case eventTypeProductResourcePermissionUpdated:
		return dispatchTyped(ctx, event.Data, h.onProductResourcePermissionUpdated)
	case eventTypeProductResourcePermissionDeleted:
		return dispatchTyped(ctx, event.Data, h.onProductResourcePermissionDeleted)
	case eventTypeProductResourceTypeCreated:
		return dispatchTyped(ctx, event.Data, h.onProductResourceTypeCreated)
	case eventTypeProductResourceTypeUpdated:
		return dispatchTyped(ctx, event.Data, h.onProductResourceTypeUpdated)
	case eventTypeProductResourceTypeDeleted:
		return dispatchTyped(ctx, event.Data, h.onProductResourceTypeDeleted)
	default:
		return nil
	}
}

func dispatchTyped[T any](ctx context.Context, raw json.RawMessage, handlers []func(context.Context, T) error) error {
	if len(handlers) == 0 {
		return nil
	}
	var payload T
	if err := json.Unmarshal(raw, &payload); err != nil {
		return fmt.Errorf("%w: %w", ErrWebhookPayload, err)
	}
	for _, fn := range handlers {
		if err := fn(ctx, payload); err != nil {
			return err
		}
	}
	return nil
}
