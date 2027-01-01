package config

import "testing"

func TestLoadConfigReadsDatabaseURL(t *testing.T) {
	want := "postgres://movie_user:password@localhost:5432/movie_service?sslmode=disable"
	t.Setenv("DATABASE_URL", want)

	got := LoadConfig()
	if got.DatabaseURL != want {
		t.Fatalf("DatabaseURL = %q, want %q", got.DatabaseURL, want)
	}
}
