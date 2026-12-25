package security_test

import (
	"fmt"
	"hash/crc32"
	"strings"
	"testing"

	"anchor/internal/security"
)

const (
	validAPIKey             = "anchor_prd_apikey_9X6jJUsSGSfbqL0bqawCPQK19rl2OIJSTvKOk8zeuTMqz3CZ_86cd7e60"
	hashedAPIKey            = "495b1076e751b344586f162deeea2f7e419ab692378514195aec517640ed96bd"
	validOrganizationAPIKey = "anchor_org_apikey_9X6jJUsSGSfbqL0bqawCPQK19rl2OIJSTvKOk8zeuTMqz3CZ_86cd7e60"
	customRootPrefix        = "acme"
)

// requireAPIKeyFormat checks the prefix, 48 random characters, an underscore and
// the CRC32 of the random characters in 8 hex digits.
func requireAPIKeyFormat(t *testing.T, prefix, key string) {
	t.Helper()
	secret, found := strings.CutPrefix(key, prefix)
	if !found || len(secret) != 57 {
		t.Fatalf("API key %q does not have the prefix %q and 57 more characters", key, prefix)
	}
	if want := fmt.Sprintf("_%08x", crc32.ChecksumIEEE([]byte(secret[:48]))); secret[48:] != want {
		t.Fatalf("API key %q ends with %q, want %q", key, secret[48:], want)
	}
}

func TestGenerateProductAPIKey(t *testing.T) {
	tests := []struct {
		name    string
		wantErr bool
	}{
		{
			name:    "Generate valid API key",
			wantErr: false,
		},
	}
	for _, tt := range tests {
		t.Run(
			tt.name, func(t *testing.T) {
				got, err := security.GenerateProductAPIKey()
				if (err != nil) != tt.wantErr {
					t.Errorf("security.GenerateProductAPIKey() error = %v, wantErr %v", err, tt.wantErr)
					return
				}
				if err == nil {
					requireAPIKeyFormat(t, security.DefaultProductAPIKeyPrefix, got)
				}
			},
		)
	}
}

func TestGenerateOrganizationAPIKey(t *testing.T) {
	tests := []struct {
		name    string
		wantErr bool
	}{
		{
			name:    "Generate valid organization API key",
			wantErr: false,
		},
	}
	for _, tt := range tests {
		t.Run(
			tt.name, func(t *testing.T) {
				got, err := security.GenerateOrganizationAPIKey(security.DefaultOrganizationAPIKeyRootPrefix)
				if (err != nil) != tt.wantErr {
					t.Errorf("security.GenerateOrganizationAPIKey() error = %v, wantErr %v", err, tt.wantErr)
					return
				}
				if err == nil {
					requireAPIKeyFormat(t, security.DefaultOrganizationAPIKeyPrefix, got)
				}
			},
		)
	}
}

func TestGenerateAPIKeysWithCustomOrganizationRootPrefix(t *testing.T) {
	productKey, err := security.GenerateProductAPIKey()
	if err != nil {
		t.Fatalf("security.GenerateProductAPIKey() failed: %v", err)
	}
	requireAPIKeyFormat(t, security.DefaultProductAPIKeyPrefix, productKey)

	organizationKey, err := security.GenerateOrganizationAPIKey(customRootPrefix)
	if err != nil {
		t.Fatalf("security.GenerateOrganizationAPIKey() failed: %v", err)
	}
	requireAPIKeyFormat(t, customRootPrefix+"_org_apikey_", organizationKey)
}

func TestIsValidOrganizationAPIKeyRootPrefix(t *testing.T) {
	tests := []struct {
		name   string
		prefix string
		want   bool
	}{
		{name: "default", prefix: security.DefaultOrganizationAPIKeyRootPrefix, want: true},
		{name: "lowercase with number", prefix: "acme2", want: true},
		{name: "internal underscore", prefix: "acme_prod", want: true},
		{name: "too short", prefix: "a", want: false},
		{name: "starts with number", prefix: "1acme", want: false},
		{name: "uppercase", prefix: "Acme", want: false},
		{name: "dash", prefix: "acme-prod", want: false},
		{name: "trailing underscore", prefix: "acme_", want: false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := security.IsValidOrganizationAPIKeyRootPrefix(tt.prefix); got != tt.want {
				t.Fatalf("security.IsValidOrganizationAPIKeyRootPrefix(%q) = %v, want %v", tt.prefix, got, tt.want)
			}
		})
	}
}

func TestHashSecret(t *testing.T) {
	type args struct {
		apiKey string
	}
	tests := []struct {
		name string
		args args
		want string
	}{
		{
			name: "Hash valid API key",
			args: args{
				apiKey: validAPIKey,
			},
			want: hashedAPIKey,
		},
	}
	for _, tt := range tests {
		t.Run(
			tt.name, func(t *testing.T) {
				if got := security.HashSecret(tt.args.apiKey); got != tt.want {
					t.Errorf("security.HashSecret() = %v, want %v", got, tt.want)
				}
			},
		)
	}
}

func TestObfuscateProductAPIKey(t *testing.T) {
	type args struct {
		apiKey string
	}
	tests := []struct {
		name string
		args args
		want string
	}{
		{
			name: "Obfuscate valid API key",
			args: args{
				apiKey: validAPIKey,
			},
			want: "anchor_prd_apikey_***_86cd7e60",
		},
	}
	for _, tt := range tests {
		t.Run(
			tt.name, func(t *testing.T) {
				if got := security.ObfuscateProductAPIKey(tt.args.apiKey); got != tt.want {
					t.Errorf("security.ObfuscateProductAPIKey() = %v, want %v", got, tt.want)
				}
			},
		)
	}
}

func TestObfuscateOrganizationAPIKey(t *testing.T) {
	tests := []struct {
		name string
		args struct{ apiKey string }
		want string
	}{
		{
			name: "Obfuscate valid API key",
			args: struct{ apiKey string }{apiKey: validOrganizationAPIKey},
			want: "anchor_org_apikey_***_86cd7e60",
		},
	}
	for _, tt := range tests {
		t.Run(
			tt.name, func(t *testing.T) {
				if got := security.ObfuscateOrganizationAPIKey(
					security.DefaultOrganizationAPIKeyRootPrefix,
					tt.args.apiKey,
				); got != tt.want {
					t.Errorf("security.ObfuscateOrganizationAPIKey() = %v, want %v", got, tt.want)
				}
			},
		)
	}
}

func TestGenerateMultipleUniqueAPIKeys(t *testing.T) {
	const numKeys = 100
	keys := make(map[string]bool)

	for i := range numKeys {
		key, err := security.GenerateProductAPIKey()
		if err != nil {
			t.Fatalf("security.GenerateProductAPIKey() failed on iteration %d: %v", i, err)
		}

		if keys[key] {
			t.Fatalf("security.GenerateProductAPIKey() generated duplicate key: %s", key)
		}
		keys[key] = true

		requireAPIKeyFormat(t, security.DefaultProductAPIKeyPrefix, key)
	}
}

func TestAPIKeyRoundTrip(t *testing.T) {
	apiKey, err := security.GenerateProductAPIKey()
	if err != nil {
		t.Fatalf("security.GenerateProductAPIKey() failed: %v", err)
	}

	hashedKey := security.HashSecret(apiKey)
	if hashedKey == "" {
		t.Fatal("security.HashSecret() returned empty string")
	}

	obfuscated := security.ObfuscateProductAPIKey(apiKey)
	if !strings.HasPrefix(obfuscated, security.DefaultProductAPIKeyPrefix) {
		t.Errorf("security.ObfuscateProductAPIKey() didn't preserve prefix: %s", obfuscated)
	}
	if !strings.Contains(obfuscated, "***") {
		t.Errorf("security.ObfuscateProductAPIKey() didn't obfuscate middle: %s", obfuscated)
	}
}
