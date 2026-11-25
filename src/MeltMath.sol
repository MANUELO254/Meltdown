// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @title MeltMath
/// @notice Pure bleed math. The melted amount is a function of time only, so a missed
///         cron tick never changes what anyone owes; ticks only move money that already melted.
library MeltMath {
    uint256 internal constant BPS = 10_000;

    /// @param stake        Amount staked.
    /// @param rateBps      Melt per period, in basis points of the stake (before earn-back).
    /// @param capBps       Maximum share of the stake that can ever melt.
    /// @param period       Length of one bleed period, in seconds.
    /// @param bleedStart   Deadline + grace. Nothing melts at or before this time.
    /// @param cpMelted     Amount melted at the last checkpoint (taken when a milestone is hit).
    /// @param cpTime       Time of the last checkpoint (0 if none).
    /// @param total        Number of milestones on the commitment.
    /// @param hit          Number of milestones hit since the checkpoint's rate applied.
    /// @param t            Time to evaluate at. Must be >= cpTime.
    function melted(
        uint256 stake,
        uint256 rateBps,
        uint256 capBps,
        uint256 period,
        uint256 bleedStart,
        uint256 cpMelted,
        uint256 cpTime,
        uint256 total,
        uint256 hit,
        uint256 t
    ) internal pure returns (uint256) {
        if (t <= bleedStart) return cpMelted;

        uint256 cap = (stake * capBps) / BPS;
        uint256 periodsNow = (t - bleedStart) / period;
        uint256 periodsCp = cpTime > bleedStart ? (cpTime - bleedStart) / period : 0;
        uint256 effRate = total == 0 ? rateBps : (rateBps * (total - hit)) / total;

        uint256 m = cpMelted + (stake * effRate * (periodsNow - periodsCp)) / BPS;
        return m > cap ? cap : m;
    }
}
