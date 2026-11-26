// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {MeltVault} from "./MeltVault.sol";

/// @notice The melt presets offered in the app. The vault itself accepts any valid terms; these are
///         the numbers the frontend, scripts and tests share. All keep the 50% cap.
///
///         Urgent  (a vote, a signature):  2% per hour    -> cap after 25 hours
///         Normal  (default):             10% per day     -> cap after 5 days
///         Long    (a long goal):         15% per week    -> cap after 4 weeks (15, 30, 45, then 50)
///         Demo    (video only):          10% per minute  -> cap after 5 minutes, no grace
library Presets {
    enum Kind { Urgent, Normal, Long, Demo }

    uint16 internal constant CAP_BPS = 5_000;

    /// @return rateBps melt per period, in basis points of the stake
    /// @return period  seconds per melt period
    /// @return grace   seconds after the deadline before melting starts
    function params(Kind k) internal pure returns (uint16 rateBps, uint32 period, uint32 grace) {
        if (k == Kind.Urgent) return (200, 1 hours, 1 hours);
        if (k == Kind.Normal) return (1_000, 1 days, 1 days);
        if (k == Kind.Long) return (1_500, 1 weeks, 1 weeks);
        return (1_000, 1 minutes, 0); // Demo
    }

    /// @notice Number of periods until the cap is reached (rounded up).
    function periodsToCap(Kind k) internal pure returns (uint32) {
        (uint16 rate,,) = params(k);
        return uint32((uint256(CAP_BPS) + rate - 1) / rate);
    }

    /// @notice Full terms for a preset. The commitment closes as failed one period after the cap
    ///         is reached, so a preset can always melt all the way to its cap.
    function terms(Kind k, address token, uint128 stake, uint64 deadline)
        internal
        pure
        returns (MeltVault.Terms memory t)
    {
        (uint16 rate, uint32 period, uint32 grace) = params(k);
        t = MeltVault.Terms({
            token: token,
            stake: stake,
            rateBps: rate,
            capBps: CAP_BPS,
            period: period,
            deadline: deadline,
            grace: grace,
            expiryDelay: grace + (periodsToCap(k) + 1) * period
        });
    }
}
