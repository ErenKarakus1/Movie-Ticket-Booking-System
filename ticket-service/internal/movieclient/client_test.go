package movieclient

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"
)

func TestGetShowtimeReturnsNotFoundFor404(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.NotFound(w, nil)
	}))
	defer server.Close()

	client, err := New(server.URL)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}

	_, err = client.GetShowtime(context.Background(), uuid.New())
	if !errors.Is(err, ErrShowtimeNotFound) {
		t.Fatalf("GetShowtime() error = %v, want %v", err, ErrShowtimeNotFound)
	}
}

func TestGetShowtimeReturnsUnavailableForUpstreamError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "temporarily unavailable", http.StatusServiceUnavailable)
	}))
	defer server.Close()

	client, err := New(server.URL)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}

	_, err = client.GetShowtime(context.Background(), uuid.New())
	if !errors.Is(err, ErrUnavailable) {
		t.Fatalf("GetShowtime() error = %v, want %v", err, ErrUnavailable)
	}
}
