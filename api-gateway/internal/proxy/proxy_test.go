package proxy

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestNewProxyForwardsRequestAndResponse(t *testing.T) {
	gin.SetMode(gin.TestMode)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil {
			http.Error(w, "could not read request body", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusCreated)
		_, _ = fmt.Fprintf(w, "%s|%s|%s|%s|%s", r.Method, r.URL.Path, r.URL.RawQuery, r.Header.Get("X-User-ID"), body)
	}))
	defer upstream.Close()

	router := gin.New()
	router.POST("/api/*path", NewProxy(upstream.URL))
	gateway := httptest.NewServer(router)
	defer gateway.Close()

	request, err := http.NewRequest(http.MethodPost, gateway.URL+"/api/movies?include=showtimes", strings.NewReader(`{"title":"Example"}`))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-User-ID", "signed-user")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	responseBody, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}

	if response.StatusCode != http.StatusCreated {
		t.Fatalf("status = %d, want %d; body=%s", response.StatusCode, http.StatusCreated, responseBody)
	}
	want := `POST|/api/movies|include=showtimes|signed-user|{"title":"Example"}`
	if got := string(responseBody); got != want {
		t.Fatalf("proxied response = %q, want %q", got, want)
	}
}
