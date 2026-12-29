package handlers

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestCreateHoldRejectsInvalidRequestsBeforeCallingServices(t *testing.T) {
	gin.SetMode(gin.TestMode)
	validShowtimeID := "8f49e053-bd50-4dd1-bf5d-6201b865aa6b"
	validUserID := "93bb2e4a-e60c-44aa-a9b4-409cc15a67a6"
	tests := []struct {
		name       string
		showtimeID string
		userID     string
		body       string
		wantStatus int
	}{
		{name: "invalid showtime ID", showtimeID: "bad-id", userID: validUserID, body: `{}`, wantStatus: http.StatusBadRequest},
		{name: "missing user ID", showtimeID: validShowtimeID, body: `{}`, wantStatus: http.StatusForbidden},
		{name: "invalid user ID", showtimeID: validShowtimeID, userID: "bad-id", body: `{}`, wantStatus: http.StatusForbidden},
		{name: "malformed JSON", showtimeID: validShowtimeID, userID: validUserID, body: `{"seat_ids":`, wantStatus: http.StatusBadRequest},
		{name: "empty seat list", showtimeID: validShowtimeID, userID: validUserID, body: `{"seat_ids":[]}`, wantStatus: http.StatusBadRequest},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			router := gin.New()
			router.POST("/showtimes/:id/holds", CreateHold(nil, nil))
			request := httptest.NewRequest(http.MethodPost, "/showtimes/"+tt.showtimeID+"/holds", strings.NewReader(tt.body))
			request.Header.Set("Content-Type", "application/json")
			if tt.userID != "" {
				request.Header.Set("X-User-ID", tt.userID)
			}
			response := httptest.NewRecorder()
			router.ServeHTTP(response, request)

			if response.Code != tt.wantStatus {
				t.Fatalf("status = %d, want %d; body=%s", response.Code, tt.wantStatus, response.Body.String())
			}
		})
	}
}

func TestGetBookingHandlerRejectsInvalidIdentityAndBookingID(t *testing.T) {
	gin.SetMode(gin.TestMode)
	validUserID := "93bb2e4a-e60c-44aa-a9b4-409cc15a67a6"
	tests := []struct {
		name       string
		bookingID  string
		userID     string
		wantStatus int
	}{
		{name: "missing user ID", bookingID: "8f49e053-bd50-4dd1-bf5d-6201b865aa6b", wantStatus: http.StatusForbidden},
		{name: "invalid user ID", bookingID: "8f49e053-bd50-4dd1-bf5d-6201b865aa6b", userID: "bad-id", wantStatus: http.StatusForbidden},
		{name: "invalid booking ID", bookingID: "bad-id", userID: validUserID, wantStatus: http.StatusBadRequest},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			router := gin.New()
			router.GET("/bookings/:id", GetBookingHandler(nil))
			request := httptest.NewRequest(http.MethodGet, "/bookings/"+tt.bookingID, nil)
			if tt.userID != "" {
				request.Header.Set("X-User-ID", tt.userID)
			}
			response := httptest.NewRecorder()
			router.ServeHTTP(response, request)

			if response.Code != tt.wantStatus {
				t.Fatalf("status = %d, want %d; body=%s", response.Code, tt.wantStatus, response.Body.String())
			}
		})
	}
}
