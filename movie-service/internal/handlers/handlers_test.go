package handlers

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func performHandlerRequest(method, path, body string, handler gin.HandlerFunc) *httptest.ResponseRecorder {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.Handle(method, path, handler)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(method, strings.ReplaceAll(path, ":id", "not-a-uuid"), strings.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(recorder, request)
	return recorder
}

func TestCreateMovieHandlerRejectsInvalidRequests(t *testing.T) {
	tests := []struct {
		name string
		body string
	}{
		{name: "malformed JSON", body: `{"title":`},
		{name: "missing required fields", body: `{}`},
		{name: "invalid release date", body: `{"title":"Film","description":"A description","duration_minutes":90,"release_date":"2030-02-30"}`},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			response := performHandlerRequest(http.MethodPost, "/movies", tt.body, CreateMovieHandler(nil))
			if response.Code != http.StatusBadRequest {
				t.Fatalf("status = %d, want %d; body=%s", response.Code, http.StatusBadRequest, response.Body.String())
			}
		})
	}
}

func TestAddShowtimeHandlerRejectsInvalidRequests(t *testing.T) {
	tests := []struct {
		name string
		path string
		body string
	}{
		{name: "invalid movie ID", path: "/movies/:id/showtimes", body: `{}`},
		{name: "malformed JSON", path: "/movies/8f49e053-bd50-4dd1-bf5d-6201b865aa6b/showtimes", body: `{"starts_at":`},
		{name: "missing start time", path: "/movies/8f49e053-bd50-4dd1-bf5d-6201b865aa6b/showtimes", body: `{"auditorium_id":"8f49e053-bd50-4dd1-bf5d-6201b865aa6b","price_cents":100}`},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			response := performHandlerRequest(http.MethodPost, tt.path, tt.body, AddShowtimeHandler(nil))
			if response.Code != http.StatusBadRequest {
				t.Fatalf("status = %d, want %d; body=%s", response.Code, http.StatusBadRequest, response.Body.String())
			}
		})
	}
}
