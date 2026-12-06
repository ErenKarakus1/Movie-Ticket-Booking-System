package handlers

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/ErenKarakus1/Movie-Ticket-Booking-System/ticket-service/internal/models"
	"github.com/ErenKarakus1/Movie-Ticket-Booking-System/ticket-service/internal/movieclient"
	"github.com/ErenKarakus1/Movie-Ticket-Booking-System/ticket-service/internal/repository"
	"github.com/ErenKarakus1/Movie-Ticket-Booking-System/ticket-service/internal/services"
	"github.com/ErenKarakus1/Movie-Ticket-Booking-System/ticket-service/internal/validations"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/gorilla/websocket"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

var seatsUpgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	// Seat availability is public and this endpoint does not use cookies.
	CheckOrigin: func(*http.Request) bool { return true },
}

func SeatsWebSocketHandler(client *redis.Client, movies *movieclient.Client) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		showtimeID, err := uuid.Parse(ctx.Param("id"))
		if err != nil {
			ctx.JSON(http.StatusBadRequest, gin.H{"error": "invalid showtime id"})
			return
		}

		if _, err := movies.GetShowtime(ctx.Request.Context(), showtimeID); err != nil {
			if errors.Is(err, movieclient.ErrShowtimeNotFound) {
				ctx.JSON(http.StatusNotFound, gin.H{"error": "showtime not found"})
				return
			}
			ctx.JSON(http.StatusServiceUnavailable, gin.H{"error": "movie service unavailable"})
			return
		}

		wsCtx, cancel := context.WithCancel(ctx.Request.Context())
		defer cancel()
		pubsub := client.Subscribe(wsCtx, "seats:"+showtimeID.String())
		defer pubsub.Close()
		if _, err := pubsub.Receive(wsCtx); err != nil {
			ctx.JSON(http.StatusServiceUnavailable, gin.H{"error": "seat updates unavailable"})
			return
		}

		conn, err := seatsUpgrader.Upgrade(ctx.Writer, ctx.Request, nil)
		if err != nil {
			return
		}
		defer conn.Close()

		message := []byte("{\"type\":\"seats_changed\",\"showtime_id\":\"" + showtimeID.String() + "\"}")
		conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
		if err := conn.WriteMessage(websocket.TextMessage, message); err != nil {
			return
		}

		conn.SetReadLimit(512)
		conn.SetReadDeadline(time.Now().Add(60 * time.Second))
		conn.SetPongHandler(func(string) error {
			return conn.SetReadDeadline(time.Now().Add(60 * time.Second))
		})
		readClosed := make(chan struct{})
		go func() {
			defer close(readClosed)
			for {
				if _, _, err := conn.ReadMessage(); err != nil {
					return
				}
			}
		}()

		pingTicker := time.NewTicker(25 * time.Second)
		defer pingTicker.Stop()
		for {
			select {
			case <-readClosed:
				return
			case <-wsCtx.Done():
				return
			case _, ok := <-pubsub.Channel():
				if !ok {
					return
				}
				conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
				if err := conn.WriteMessage(websocket.TextMessage, message); err != nil {
					return
				}
			case <-pingTicker.C:
				conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
				if err := conn.WriteMessage(websocket.PingMessage, nil); err != nil {
					return
				}
			}
		}
	}
}

func CreateHold(client *redis.Client, movies *movieclient.Client) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		showtimeID := ctx.Param("id")
		if showtimeID == "" {
			ctx.JSON(http.StatusBadRequest, gin.H{"error": "showtime id is required"})
			return
		}
		parsedShowtimeID, err := uuid.Parse(showtimeID)
		if err != nil {
			ctx.JSON(http.StatusBadRequest, gin.H{"error": "invalid showtime id"})
			return
		}

		userID := ctx.GetHeader("X-User-ID")
		if userID == "" {
			ctx.JSON(http.StatusForbidden, gin.H{"error": "forbidden"})
			return
		}

		parsedUserID, err := uuid.Parse(userID)
		if err != nil {
			ctx.JSON(http.StatusForbidden, gin.H{"error": "forbidden"})
			return
		}

		var req models.CreateHoldRequest
		if err := ctx.ShouldBindJSON(&req); err != nil {
			ctx.JSON(http.StatusBadRequest, gin.H{"error": "invalid request body"})
			return
		}
		if err := validations.ValidateCreateHoldRequest(req); err != nil {
			ctx.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}

		holdDetails, err := services.CreateHold(ctx.Request.Context(), client, movies, parsedShowtimeID, req.SeatIDs, parsedUserID)
		if err != nil {
			if errors.Is(err, services.ErrSeatAlreadyHeld) {
				ctx.JSON(http.StatusConflict, gin.H{"error": "seat is already held"})
				return
			}
			if errors.Is(err, movieclient.ErrShowtimeNotFound) {
				ctx.JSON(http.StatusNotFound, gin.H{"error": "showtime not found"})
				return
			}
			if errors.Is(err, services.ErrSeatNotInShowtime) {
				ctx.JSON(http.StatusBadRequest, gin.H{"error": "one or more seats do not belong to this showtime"})
				return
			}
			if errors.Is(err, services.ErrShowtimeStarted) {
				ctx.JSON(http.StatusConflict, gin.H{"error": "showtime has already started"})
				return
			}
			if errors.Is(err, movieclient.ErrUnavailable) {
				ctx.JSON(http.StatusServiceUnavailable, gin.H{"error": "movie service unavailable"})
				return
			}
			ctx.JSON(http.StatusInternalServerError, gin.H{"error": "internal server error"})
			return
		}

		ctx.JSON(http.StatusCreated, holdDetails)
	}
}

func GetShowtimeSeatsHandler(client *redis.Client, movies *movieclient.Client, pool *pgxpool.Pool) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		showtimeID, err := uuid.Parse(ctx.Param("id"))
		if err != nil {
			ctx.JSON(http.StatusBadRequest, gin.H{"error": "invalid showtime ID"})
			return
		}

		seats, err := services.GetShowtimeSeats(ctx.Request.Context(), client, movies, pool, showtimeID)
		if err != nil {
			if errors.Is(err, movieclient.ErrShowtimeNotFound) {
				ctx.JSON(http.StatusNotFound, gin.H{"error": "showtime not found"})
				return
			}
			if errors.Is(err, movieclient.ErrUnavailable) {
				ctx.JSON(http.StatusServiceUnavailable, gin.H{"error": "movie service unavailable"})
				return
			}
			ctx.JSON(http.StatusInternalServerError, gin.H{"error": "internal server error"})
			return
		}

		ctx.JSON(http.StatusOK, seats)
	}
}

func DeleteHoldHandler(client *redis.Client) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		userID := ctx.GetHeader("X-User-ID")
		if userID == "" {
			ctx.JSON(http.StatusForbidden, gin.H{"error": "forbidden"})
			return
		}

		parsedUserID, err := uuid.Parse(userID)
		if err != nil {
			ctx.JSON(http.StatusForbidden, gin.H{"error": "forbidden"})
			return
		}

		holdID := ctx.Param("id")
		if holdID == "" {
			ctx.JSON(http.StatusBadRequest, gin.H{"error": "hold id is required"})
			return
		}
		parsedHoldID, err := uuid.Parse(holdID)
		if err != nil {
			ctx.JSON(http.StatusBadRequest, gin.H{"error": "invalid hold id"})
			return
		}

		err = services.DeleteHold(ctx.Request.Context(), client, parsedHoldID, parsedUserID)
		if err != nil {
			if errors.Is(err, services.ErrHoldExpiredOrMissing) {
				ctx.JSON(http.StatusNotFound, gin.H{"error": "hold expired or missing"})
				return
			}
			if errors.Is(err, services.ErrHoldDoesntBelongToUser) {
				ctx.JSON(http.StatusForbidden, gin.H{"error": "you are not authorized to access this hold"})
				return
			}
			ctx.JSON(http.StatusInternalServerError, gin.H{"error": "internal server error"})
			return
		}

		ctx.Status(http.StatusOK)
	}
}

func ConfirmHoldHandler(client *redis.Client, movies *movieclient.Client, pool *pgxpool.Pool) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		userID := ctx.GetHeader("X-User-ID")
		if userID == "" {
			ctx.JSON(http.StatusForbidden, gin.H{"error": "forbidden"})
			return
		}

		parsedUserID, err := uuid.Parse(userID)
		if err != nil {
			ctx.JSON(http.StatusForbidden, gin.H{"error": "forbidden"})
			return
		}

		holdID := ctx.Param("id")
		if holdID == "" {
			ctx.JSON(http.StatusBadRequest, gin.H{"error": "hold id is required"})
			return
		}
		parsedHoldID, err := uuid.Parse(holdID)
		if err != nil {
			ctx.JSON(http.StatusBadRequest, gin.H{"error": "invalid hold id"})
			return
		}

		booking, err := services.ConfirmHold(ctx.Request.Context(), client, movies, pool, parsedUserID, parsedHoldID)
		if err != nil {
			if errors.Is(err, services.ErrHoldExpiredOrMissing) {
				ctx.JSON(http.StatusNotFound, gin.H{"error": "hold expired or missing"})
				return
			}
			if errors.Is(err, services.ErrHoldDoesntBelongToUser) {
				ctx.JSON(http.StatusForbidden, gin.H{"error": "forbidden"})
				return
			}
			if errors.Is(err, movieclient.ErrShowtimeNotFound) {
				ctx.JSON(http.StatusNotFound, gin.H{"error": "showtime not found"})
				return
			}
			if errors.Is(err, movieclient.ErrUnavailable) {
				ctx.JSON(http.StatusServiceUnavailable, gin.H{"error": "movie service unavailable"})
				return
			}
			if errors.Is(err, services.ErrSeatAlreadyBooked) {
				ctx.JSON(http.StatusConflict, gin.H{"error": "one or more seats are already booked"})
				return
			}
			ctx.JSON(http.StatusInternalServerError, gin.H{"error": "internal server error"})
			return
		}

		ctx.JSON(http.StatusCreated, booking)
	}
}

func GetBookingHandler(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		userID := ctx.GetHeader("X-User-ID")
		if userID == "" {
			ctx.JSON(http.StatusForbidden, gin.H{"error": "forbidden"})
			return
		}

		parsedUserID, err := uuid.Parse(userID)
		if err != nil {
			ctx.JSON(http.StatusForbidden, gin.H{"error": "forbidden"})
			return
		}

		bookingID := ctx.Param("id")
		if bookingID == "" {
			ctx.JSON(http.StatusBadRequest, gin.H{"error": "booking id is required"})
			return
		}
		parsedBookingID, err := uuid.Parse(bookingID)
		if err != nil {
			ctx.JSON(http.StatusBadRequest, gin.H{"error": "invalid booking id"})
			return
		}

		resp, err := services.GetBooking(ctx.Request.Context(), pool, parsedBookingID, parsedUserID)
		if err != nil {
			if errors.Is(err, repository.ErrBookingNotFound) {
				ctx.JSON(http.StatusNotFound, gin.H{"error": "booking not found"})
				return
			}
			ctx.JSON(http.StatusInternalServerError, gin.H{"error": "internal server error"})
			return
		}

		ctx.JSON(http.StatusOK, resp)
	}
}

func RedeemBookingHandler(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		bookingID, err := uuid.Parse(ctx.Param("id"))
		if err != nil {
			ctx.JSON(http.StatusBadRequest, gin.H{"error": "invalid booking id"})
			return
		}

		err = services.RedeemBooking(ctx.Request.Context(), pool, bookingID)
		if err != nil {
			if errors.Is(err, services.ErrBookingNotFound) {
				ctx.JSON(http.StatusNotFound, gin.H{"error": "booking not found"})
				return
			}
			if errors.Is(err, services.ErrBookingAlreadyChecked) {
				ctx.JSON(http.StatusConflict, gin.H{"error": "booking has already been checked"})
				return
			}
			ctx.JSON(http.StatusInternalServerError, gin.H{"error": "internal server error"})
			return
		}

		ctx.Status(http.StatusNoContent)
	}
}

func GetAllBookingsHandler(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		userID := ctx.GetHeader("X-User-ID")
		if userID == "" {
			ctx.JSON(http.StatusForbidden, gin.H{"error": "forbidden"})
			return
		}

		parsedUserID, err := uuid.Parse(userID)
		if err != nil {
			ctx.JSON(http.StatusForbidden, gin.H{"error": "forbidden"})
			return
		}

		resp, err := services.GetAllBookings(ctx.Request.Context(), pool, parsedUserID)
		if err != nil {
			ctx.JSON(http.StatusInternalServerError, gin.H{"error": "internal server error"})
			return
		}
		if resp == nil {
			resp = []models.GetBookingResponse{}
		}

		ctx.JSON(http.StatusOK, gin.H{"bookings": resp})
	}
}
