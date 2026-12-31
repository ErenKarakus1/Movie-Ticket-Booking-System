package config

import "testing"

func TestLoadConfigReadsRequiredEnvironmentValues(t *testing.T) {
	wantDatabaseURL := "postgres://auth_user:password@localhost:5432/auth_service?sslmode=disable"
	wantJWTSecret := "test-jwt-secret"
	t.Setenv("DATABASE_URL", wantDatabaseURL)
	t.Setenv("JWT_SECRET", wantJWTSecret)

	got := LoadConfig()
	if got.DatabaseURL != wantDatabaseURL {
		t.Errorf("DatabaseURL = %q, want %q", got.DatabaseURL, wantDatabaseURL)
	}
	if got.JWTSecret != wantJWTSecret {
		t.Errorf("JWTSecret = %q, want %q", got.JWTSecret, wantJWTSecret)
	}
}
