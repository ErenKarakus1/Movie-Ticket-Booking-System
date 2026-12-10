package config

import "testing"

func TestLoadConfigUsesLocalDefaultsForOptionalServices(t *testing.T) {
	t.Setenv("JWT_SECRET", "test-secret")
	t.Setenv("AUTH_SERVICE_URL", "")
	t.Setenv("MOVIE_SERVICE_URL", "")
	t.Setenv("TICKET_SERVICE_URL", "")
	t.Setenv("REDIS_URL", "")

	cfg := LoadConfig()

	if cfg.JWTSecret != "test-secret" {
		t.Errorf("JWTSecret = %q, want %q", cfg.JWTSecret, "test-secret")
	}
	if cfg.AuthServiceURL != "http://localhost:8081" {
		t.Errorf("AuthServiceURL = %q, want %q", cfg.AuthServiceURL, "http://localhost:8081")
	}
	if cfg.MovieServiceURL != "http://localhost:8082" {
		t.Errorf("MovieServiceURL = %q, want %q", cfg.MovieServiceURL, "http://localhost:8082")
	}
	if cfg.TicketServiceURL != "http://localhost:8083" {
		t.Errorf("TicketServiceURL = %q, want %q", cfg.TicketServiceURL, "http://localhost:8083")
	}
	if cfg.RedisURL != "redis://localhost:6379/0" {
		t.Errorf("RedisURL = %q, want %q", cfg.RedisURL, "redis://localhost:6379/0")
	}
}

func TestLoadConfigUsesEnvironmentForOptionalServices(t *testing.T) {
	t.Setenv("JWT_SECRET", "test-secret")
	t.Setenv("AUTH_SERVICE_URL", "http://auth.internal:8081")
	t.Setenv("MOVIE_SERVICE_URL", "http://movie.internal:8082")
	t.Setenv("TICKET_SERVICE_URL", "http://ticket.internal:8083")
	t.Setenv("REDIS_URL", "redis://redis.internal:6379/2")

	cfg := LoadConfig()

	if cfg.AuthServiceURL != "http://auth.internal:8081" {
		t.Errorf("AuthServiceURL = %q", cfg.AuthServiceURL)
	}
	if cfg.MovieServiceURL != "http://movie.internal:8082" {
		t.Errorf("MovieServiceURL = %q", cfg.MovieServiceURL)
	}
	if cfg.TicketServiceURL != "http://ticket.internal:8083" {
		t.Errorf("TicketServiceURL = %q", cfg.TicketServiceURL)
	}
	if cfg.RedisURL != "redis://redis.internal:6379/2" {
		t.Errorf("RedisURL = %q", cfg.RedisURL)
	}
}
