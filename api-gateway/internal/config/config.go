package config

import (
	"log"
	"os"

	"github.com/joho/godotenv"
)

type Config struct {
	JWTSecret       string
	AuthServiceURL  string
	MovieServiceURL string
	TicketServiceURL string
	RedisURL        string
}

func LoadConfig() Config {
	_ = godotenv.Load()
	return Config{
		JWTSecret:        getEnv("JWT_SECRET"),
		AuthServiceURL:   getEnvOrDefault("AUTH_SERVICE_URL", "http://localhost:8081"),
		MovieServiceURL:  getEnvOrDefault("MOVIE_SERVICE_URL", "http://localhost:8082"),
		TicketServiceURL: getEnvOrDefault("TICKET_SERVICE_URL", "http://localhost:8083"),
		RedisURL:         getEnvOrDefault("REDIS_URL", "redis://localhost:6379/0"),
	}
}

func getEnvOrDefault(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func getEnv(key string) string {
	value := os.Getenv(key)
	if value == "" {
		log.Fatalf("%s is not set", key)
	}
	return value
}
