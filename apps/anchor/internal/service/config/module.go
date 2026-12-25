package config

import "github.com/nanostack-dev/nanostack-framework/core/nano"

// Module provides the core configuration to the code that shares one value
// of it, and the auth settings.
var Module = nano.Module("core-config", //nolint:gochecknoglobals // A nano module is a package-level value.
	nano.Providers(NewCoreConfig, ProvideAuthConfig),
)

// NewCoreConfig shares the core section of the bound configuration.
func NewCoreConfig(cfg CoreConfig) *CoreConfig {
	return new(cfg)
}

// ProvideAuthConfig extracts AuthConfig from CoreConfig. LoadConfig refuses a
// lifetime below one second: read as zero, it would expire every token at issue.
func ProvideAuthConfig(coreCfg *CoreConfig) AuthConfig {
	return coreCfg.Auth
}
