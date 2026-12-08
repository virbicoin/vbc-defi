// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

/// Test only. A contract wallet whose receive() reads its own storage before it accepts VBC,
/// as many wallets and vaults do. transfer() gives the receiver 2,300 gas: enough here under
/// Constantinople (SLOAD costs 200), not enough from Istanbul (EIP-1884: SLOAD costs 800).
contract DepositableWallet {
    address private immutable owner = msg.sender;
    bool public depositable = true;
    uint256 public limit = type(uint256).max;

    event Deposit(address indexed from, uint256 amount);

    receive() external payable {
        require(depositable && msg.value <= limit, "not depositable");
        emit Deposit(msg.sender, msg.value);
    }

    /// Calls another contract as this wallet (to unwrap WVBC, remove liquidity, withdraw fees...).
    function execute(address target, bytes calldata data) external {
        require(msg.sender == owner, "not owner");
        (bool ok, bytes memory ret) = target.call(data);
        if (!ok) assembly { revert(add(ret, 32), mload(ret)) }
    }
}
