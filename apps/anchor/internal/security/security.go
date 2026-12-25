package security

import (
	"context"
	"crypto/rand"
	"fmt"
	"hash/crc32"
	"math/big"
	"regexp"

	frameworkcrypto "github.com/nanostack-dev/nanostack-framework/pkg/crypto"
	"github.com/nanostack-dev/nanostack-framework/pkg/fault"
)

const (
	DefaultOrganizationAPIKeyRootPrefix = "anchor"
	//nolint:gosec //only prefix
	DefaultProductAPIKeyPrefix = "anchor_prd_apikey_"
	//nolint:gosec //only prefix
	DefaultOrganizationAPIKeyPrefix = "anchor_org_apikey_"
	apiKeyByteLength                = 48
	crc32ChecksumLength             = 8
	charset                         = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
)

var organizationAPIKeyRootPrefixPattern = regexp.MustCompile(`^[a-z][a-z0-9_]*[a-z0-9]$`)

type contextKey string

const (
	currentUserIDKey contextKey = "current_user_id"
	tenantIDKey      contextKey = "tenant_id"
	productAPIKeyKey contextKey = "product_api_key"
)

// ProductAPIKeyCaller is the product API key that authenticated a request.
type ProductAPIKeyCaller struct {
	ID   string
	Name string
	// Permissions are the key's scopes, for a route whose body can demand more
	// than the route declares.
	Permissions []string
}

// GetCurrentUserID safely retrieves the current user Name from context.
func GetCurrentUserID(ctx context.Context) (string, error) {
	userID, ok := ctx.Value(currentUserIDKey).(string)
	if !ok {
		return "", fault.Unauthorized(
			"UNAUTHORIZED_ACCESS",
			"The request has no authenticated user.",
		)
	}
	return userID, nil
}

// GetTenantID safely retrieves the tenant Name from context.
func GetTenantID(ctx context.Context) (string, error) {
	tenantID, ok := ctx.Value(tenantIDKey).(string)
	if !ok {
		return "", fault.Unauthorized(
			"UNAUTHORIZED_ACCESS",
			"The request has no authenticated tenant.",
		)
	}
	return tenantID, nil
}

func SetCurrentUserID(ctx context.Context, userID string) context.Context {
	return context.WithValue(ctx, currentUserIDKey, userID)
}

func SetTenantID(ctx context.Context, tenantID string) context.Context {
	return context.WithValue(ctx, tenantIDKey, tenantID)
}

func SetProductAPIKeyCaller(ctx context.Context, caller ProductAPIKeyCaller) context.Context {
	return context.WithValue(ctx, productAPIKeyKey, caller)
}

// GetProductAPIKeyCaller returns the product API key that authenticated the
// request, if one did.
func GetProductAPIKeyCaller(ctx context.Context) (ProductAPIKeyCaller, bool) {
	caller, ok := ctx.Value(productAPIKeyKey).(ProductAPIKeyCaller)
	return caller, ok && caller.ID != ""
}

func GenerateProductAPIKey() (string, error) {
	return generateSecret(DefaultProductAPIKeyPrefix)
}

func GenerateOrganizationAPIKey(rootPrefix string) (string, error) {
	return generateSecret(OrganizationAPIKeyPrefix(rootPrefix))
}

func OrganizationAPIKeyPrefix(rootPrefix string) string {
	return normalizeOrganizationAPIKeyRootPrefix(rootPrefix) + "_org_apikey_"
}

func IsValidOrganizationAPIKeyRootPrefix(rootPrefix string) bool {
	return len(rootPrefix) >= 2 && len(rootPrefix) <= 32 && organizationAPIKeyRootPrefixPattern.MatchString(rootPrefix)
}

func normalizeOrganizationAPIKeyRootPrefix(rootPrefix string) string {
	if rootPrefix == "" {
		return DefaultOrganizationAPIKeyRootPrefix
	}

	return rootPrefix
}

// generateSecret generates secret for anchor, it uses a prefix, random bytes, and a CRC32 checksum.
func generateSecret(prefix string) (string, error) {
	bytes := make([]byte, apiKeyByteLength)
	for i := range bytes {
		n, err := rand.Int(rand.Reader, big.NewInt(int64(len(charset))))
		if err != nil {
			return "", fault.ErrUnexpected
		}
		bytes[i] = charset[n.Int64()]
	}
	checksum := crc32.Checksum(bytes, crc32.MakeTable(crc32.IEEE))
	hexChecksum := fmt.Sprintf("%08x", checksum)
	return prefix + string(bytes) + "_" + hexChecksum, nil
}

func HashSecret(apiKey string) string {
	return frameworkcrypto.HashSHA256String(apiKey)
}

func ObfuscateProductAPIKey(apiKey string) string {
	prefix := DefaultProductAPIKeyPrefix
	crc32Part := apiKey[len(apiKey)-crc32ChecksumLength-1:]
	return prefix + "***" + crc32Part
}

func ObfuscateOrganizationAPIKey(rootPrefix string, apiKey string) string {
	prefix := OrganizationAPIKeyPrefix(rootPrefix)
	crc32Part := apiKey[len(apiKey)-crc32ChecksumLength-1:]
	return prefix + "***" + crc32Part
}
