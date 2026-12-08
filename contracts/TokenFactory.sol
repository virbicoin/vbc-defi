// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title LaunchpadToken
 * @dev ERC20 token created by the TokenFactory
 */
contract LaunchpadToken is ERC20 {
    uint8 private _decimals;

    constructor(
        string memory name_,
        string memory symbol_,
        uint8 decimals_,
        uint256 totalSupply_,
        address owner_
    ) ERC20(name_, symbol_) {
        _decimals = decimals_;
        _mint(owner_, totalSupply_);
    }

    function decimals() public view virtual override returns (uint8) {
        return _decimals;
    }
}

/**
 * @title TokenFactory
 * @dev Factory contract for creating ERC20 tokens on VirBiCoin Launchpad
 */
contract TokenFactory is Ownable {
    struct TokenInfo {
        address creator;
        string name;
        string symbol;
        uint8 decimals;
        uint256 totalSupply;
        uint256 createdAt;
    }

    address[] public tokens;
    mapping(address => TokenInfo) public tokenInfo;
    mapping(address => bool) public isFactoryToken;
    mapping(address => address[]) public creatorTokens;
    uint256 public creationFee;

    event TokenCreated(
        address indexed token,
        address indexed creator,
        string name,
        string symbol,
        uint8 decimals,
        uint256 totalSupply
    );
    event CreationFeeUpdated(uint256 oldFee, uint256 newFee);
    event FeesWithdrawn(address indexed to, uint256 amount);

    constructor(uint256 _creationFee) Ownable(msg.sender) {
        creationFee = _creationFee;
    }

    function createToken(
        string memory name,
        string memory symbol,
        uint8 decimals_,
        uint256 totalSupply_
    ) external payable returns (address token) {
        require(bytes(name).length > 0, "Name cannot be empty");
        require(bytes(symbol).length > 0 && bytes(symbol).length <= 11, "Symbol must be 1-11 characters");
        require(decimals_ <= 18, "Decimals must be <= 18");
        require(totalSupply_ > 0, "Total supply must be > 0");
        require(msg.value >= creationFee, "Insufficient creation fee");

        LaunchpadToken newToken = new LaunchpadToken(
            name,
            symbol,
            decimals_,
            totalSupply_,
            msg.sender
        );

        token = address(newToken);
        tokens.push(token);
        tokenInfo[token] = TokenInfo({
            creator: msg.sender,
            name: name,
            symbol: symbol,
            decimals: decimals_,
            totalSupply: totalSupply_,
            createdAt: block.timestamp
        });
        isFactoryToken[token] = true;
        creatorTokens[msg.sender].push(token);

        if (msg.value > creationFee) {
            payable(msg.sender).transfer(msg.value - creationFee);
        }

        emit TokenCreated(token, msg.sender, name, symbol, decimals_, totalSupply_);
    }

    function getTokenCount() external view returns (uint256) {
        return tokens.length;
    }

    function getAllTokens() external view returns (address[] memory) {
        return tokens;
    }

    function getTokensByCreator(address creator) external view returns (address[] memory) {
        return creatorTokens[creator];
    }

    function setCreationFee(uint256 _newFee) external onlyOwner {
        uint256 oldFee = creationFee;
        creationFee = _newFee;
        emit CreationFeeUpdated(oldFee, _newFee);
    }

    function withdrawFees(address payable to) external onlyOwner {
        require(to != address(0), "Invalid recipient");
        uint256 balance = address(this).balance;
        require(balance > 0, "No fees to withdraw");
        to.transfer(balance);
        emit FeesWithdrawn(to, balance);
    }

    function getBalance() external view returns (uint256) {
        return address(this).balance;
    }

    receive() external payable {}
}
