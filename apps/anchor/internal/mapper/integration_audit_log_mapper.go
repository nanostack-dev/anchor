package mapper

import (
	"anchor/internal/db/gen/anchor/public/model"
	"anchor/internal/domain/integration"
)

type IntegrationAuditLogMapper struct{}

func NewIntegrationAuditLogMapper() *IntegrationAuditLogMapper {
	return &IntegrationAuditLogMapper{}
}

func (m *IntegrationAuditLogMapper) ToDomain(entity model.IntegrationAuditLogs) integration.AuditLog {
	return integration.AuditLog{
		ID:                    entity.ID,
		IntegrationInstanceID: entity.IntegrationInstanceID,
		Action:                entity.Action,
		Severity:              integration.AuditSeverity(entity.Severity),
		Message:               entity.Message,
		MetadataJSON:          MetadataJSONToDomain(entity.MetadataJSON),
		EntityType:            entity.EntityType,
		ExternalID:            entity.ExternalID,
		InternalID:            entity.InternalID,
		DiffJSON:              MetadataJSONToDomain(entity.DiffJSON),
		CreatedAt:             entity.CreatedAt,
	}
}

func (m *IntegrationAuditLogMapper) ToEntity(domain integration.AuditLog) model.IntegrationAuditLogs {
	return model.IntegrationAuditLogs{
		ID:                    domain.ID,
		IntegrationInstanceID: domain.IntegrationInstanceID,
		Action:                domain.Action,
		Severity:              string(domain.Severity),
		Message:               domain.Message,
		MetadataJSON:          MetadataJSONToEntity(domain.MetadataJSON),
		EntityType:            domain.EntityType,
		ExternalID:            domain.ExternalID,
		InternalID:            domain.InternalID,
		DiffJSON:              MetadataJSONToEntity(domain.DiffJSON),
		CreatedAt:             domain.CreatedAt,
	}
}
