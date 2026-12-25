// Package security holds the authenticated caller of a request, the names of the
// security schemes and the format of API keys.
package security

// Scheme names as declared under `components.securitySchemes` in
// cmd/http/openapi.yaml. They join the contract to the code enforcing it, so
// they are spelled once, here.
const (
	SchemePlatformBearerAuth = "platformBearerAuth"
	SchemeProductAPIKeyAuth  = "productApiKeyAuth"
)
