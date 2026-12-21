package integration

import (
	"encoding/json"
	"time"

	"github.com/nanostack-dev/nanostack-framework/pkg/ids"
)

type AuditLog struct {
	ID                    string
	IntegrationInstanceID string
	Action                string
	Severity              AuditSeverity
	Message               string
	MetadataJSON          json.RawMessage
	EntityType            string
	ExternalID            *string
	InternalID            *string
	DiffJSON              json.RawMessage
	CreatedAt             time.Time
}

// GenerateID sets the audit log's ID to a new prefixed KSUID.
func (a *AuditLog) GenerateID() {
	a.ID = ids.MustNew("ial")
}

type AuditSeverity string

const (
	AuditSeverityInfo    AuditSeverity = "INFO"
	AuditSeveritySuccess AuditSeverity = "SUCCESS"
	AuditSeverityWarning AuditSeverity = "WARNING"
	AuditSeverityError   AuditSeverity = "ERROR"
)

const (
	AuditActionIntegrationCreated  = "INTEGRATION_CREATED"
	AuditActionConfigUpdated       = "CONFIG_UPDATED"
	AuditActionIntegrationDeleted  = "INTEGRATION_DELETED"
	AuditActionWebhookReceived     = "WEBHOOK_RECEIVED"
	AuditActionWebhookProcessed    = "WEBHOOK_PROCESSED"
	AuditActionWebhookFailed       = "WEBHOOK_PROCESSING_FAILED"
	AuditActionSignatureInvalid    = "SIGNATURE_INVALID"
	AuditActionUpsertUser          = "UPSERT_USER"
	AuditActionDeleteUser          = "DELETE_USER"
	AuditActionCommandTypeInvalid  = "COMMAND_TYPE_INVALID"
	AuditActionEventParseFailed    = "EVENT_PARSE_FAILED"
	AuditActionCommandsBuildFailed = "COMMAND_BUILD_FAILED"
	AuditActionEventRetryScheduled = "EVENT_RETRY_SCHEDULED"
	AuditActionReconcileCompleted  = "RECONCILE_COMPLETED"
	AuditActionReconcileBatch      = "RECONCILE_BATCH"
	// AuditActionBanSync marks the clerk_ban_sync job's outcome: a ban or an
	// unban applied, a Clerk user not found, or a Clerk failure given up on.
	AuditActionBanSync = "BAN_SYNC"
)

// AuditActions lists every action an audit entry can carry, the closed set a
// search may filter on.
func AuditActions() []string {
	return []string{
		AuditActionIntegrationCreated,
		AuditActionConfigUpdated,
		AuditActionIntegrationDeleted,
		AuditActionWebhookReceived,
		AuditActionWebhookProcessed,
		AuditActionWebhookFailed,
		AuditActionSignatureInvalid,
		AuditActionUpsertUser,
		AuditActionDeleteUser,
		AuditActionCommandTypeInvalid,
		AuditActionEventParseFailed,
		AuditActionCommandsBuildFailed,
		AuditActionEventRetryScheduled,
		AuditActionReconcileCompleted,
		AuditActionReconcileBatch,
		AuditActionBanSync,
	}
}
