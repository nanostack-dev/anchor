package events

import (
	"fmt"
	"syscall"

	"anchor/internal/netguard"
)

func refuseNonPublicDial(network, address string, rawConn syscall.RawConn) error {
	if err := netguard.RefuseNonPublicDial(network, address, rawConn); err != nil {
		return fmt.Errorf("events: %w", err)
	}
	return nil
}
