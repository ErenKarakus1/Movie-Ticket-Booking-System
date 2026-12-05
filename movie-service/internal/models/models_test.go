package models

import "testing"

func TestRequestNormalization(t *testing.T) {
	t.Run("movie trims title and description", func(t *testing.T) {
		req := AddMovieRequest{Title: "  Example  ", Description: "  A description  "}
		req.Normalize()
		if req.Title != "Example" || req.Description != "A description" {
			t.Fatalf("normalized movie fields = (%q, %q)", req.Title, req.Description)
		}
	})

	t.Run("auditorium trims name", func(t *testing.T) {
		req := CreateAuditoriumRequest{Name: "  Screen 1  "}
		req.Normalize()
		if req.Name != "Screen 1" {
			t.Fatalf("Name = %q, want %q", req.Name, "Screen 1")
		}
	})

	t.Run("seat labels are trimmed and uppercased", func(t *testing.T) {
		seats := NormalizeCreateSeatsRequest([]CreateSeatRequest{
			{RowLabel: "  a ", SeatNumber: 1},
			{RowLabel: " b  ", SeatNumber: 2},
		})
		if seats[0].RowLabel != "A" || seats[1].RowLabel != "B" {
			t.Fatalf("normalized seat labels = %q and %q, want A and B", seats[0].RowLabel, seats[1].RowLabel)
		}
	})
}

func TestCreateAuditoriumRequestNormalizeTrimsName(t *testing.T) {
	tests := []struct {
		name  string
		input string
		want  string
	}{
		{name: "surrounding spaces", input: "  Cinema Hall  ", want: "Cinema Hall"},
		{name: "tabs and newlines", input: "\t\nCinema Hall\n\t", want: "Cinema Hall"},
		{name: "inner spaces kept", input: " Cinema  Hall ", want: "Cinema  Hall"},
		{name: "already clean", input: "Cinema Hall", want: "Cinema Hall"},
		{name: "whitespace only", input: "   ", want: ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := CreateAuditoriumRequest{Name: tt.input}
			req.Normalize()
			if req.Name != tt.want {
				t.Fatalf("Normalize() name = %q, want %q", req.Name, tt.want)
			}
		})
	}
}

func TestNormalizeCreateSeatsRequestNormalizesLabels(t *testing.T) {
	got := NormalizeCreateSeatsRequest([]CreateSeatRequest{
		{RowLabel: "  a ", SeatNumber: 1},
		{RowLabel: " b  ", SeatNumber: 2},
	})
	if len(got) != 2 {
		t.Fatalf("len(got) = %d, want 2", len(got))
	}
	if got[0].RowLabel != "A" || got[1].RowLabel != "B" {
		t.Fatalf("normalized labels = %q and %q, want A and B", got[0].RowLabel, got[1].RowLabel)
	}
}
