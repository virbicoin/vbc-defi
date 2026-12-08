// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;


contract VBCGold {
    string public constant name = "VBC-Gold";
    string public constant symbol = "VBCG";
    uint8 public constant decimals = 18;
    uint256 public totalSupply;

    address public owner;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    constructor() {
        owner = msg.sender;
        uint256 initialSupply = 1_000_000 * 10**decimals; // 1,000,000 VBCG
        totalSupply = initialSupply;
        balanceOf[msg.sender] = initialSupply;
        emit Transfer(address(0), msg.sender, initialSupply);
    }

    function transfer(address to, uint256 amount) public returns (bool) {
        require(balanceOf[msg.sender] >= amount, "Insufficient balance");
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        emit Transfer(msg.sender, to, amount);
        return true;
    }

    function approve(address spender, uint256 amount) public returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) public returns (bool) {
        require(balanceOf[from] >= amount, "Insufficient balance");
        
        if (from != msg.sender && allowance[from][msg.sender] != type(uint256).max) {
            require(allowance[from][msg.sender] >= amount, "Insufficient allowance");
            allowance[from][msg.sender] -= amount;
        }

        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
        return true;
    }

    /// @notice エアドロップ用：複数アドレスに一括送金
    function airdrop(address[] calldata recipients, uint256 amount) external onlyOwner {
        uint256 total = amount * recipients.length;
        require(balanceOf[msg.sender] >= total, "Insufficient balance for airdrop");
        
        for (uint256 i = 0; i < recipients.length; i++) {
            balanceOf[msg.sender] -= amount;
            balanceOf[recipients[i]] += amount;
            emit Transfer(msg.sender, recipients[i], amount);
        }
    }

    /// @notice エアドロップ用：異なる量を一括送金
    function airdropVariableAmounts(address[] calldata recipients, uint256[] calldata amounts) external onlyOwner {
        require(recipients.length == amounts.length, "Length mismatch");
        
        for (uint256 i = 0; i < recipients.length; i++) {
            require(balanceOf[msg.sender] >= amounts[i], "Insufficient balance");
            balanceOf[msg.sender] -= amounts[i];
            balanceOf[recipients[i]] += amounts[i];
            emit Transfer(msg.sender, recipients[i], amounts[i]);
        }
    }
}
