// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Pausable.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title LaunchpadTokenV2
 * @dev Enhanced ERC20 token with Burn, Pausable, Ownable, and Metadata features
 */
contract LaunchpadTokenV2 is ERC20, ERC20Burnable, ERC20Pausable, Ownable {
    uint8 private _decimals;
    
    // メタデータ
    string public logoUrl;
    string public description;
    string public website;
    string public twitter;
    string public telegram;
    string public discord;
    
    event MetadataUpdated(string field, string value);
    
    constructor(
        string memory name_,
        string memory symbol_,
        uint8 decimals_,
        uint256 totalSupply_,
        address owner_,
        string memory logoUrl_,
        string memory description_,
        string memory website_
    ) ERC20(name_, symbol_) Ownable(owner_) {
        _decimals = decimals_;
        _mint(owner_, totalSupply_);
        
        // 初期メタデータ設定
        if (bytes(logoUrl_).length > 0) logoUrl = logoUrl_;
        if (bytes(description_).length > 0) description = description_;
        if (bytes(website_).length > 0) website = website_;
    }

    function decimals() public view virtual override returns (uint8) {
        return _decimals;
    }
    
    // ============ Pausable Functions ============
    
    /**
     * @dev トランスファーを一時停止（オーナーのみ）
     */
    function pause() external onlyOwner {
        _pause();
    }
    
    /**
     * @dev トランスファーを再開（オーナーのみ）
     */
    function unpause() external onlyOwner {
        _unpause();
    }
    
    // ============ Metadata Functions ============
    
    /**
     * @dev ロゴURLを設定（オーナーのみ）
     */
    function setLogoUrl(string memory _logoUrl) external onlyOwner {
        logoUrl = _logoUrl;
        emit MetadataUpdated("logoUrl", _logoUrl);
    }
    
    /**
     * @dev 説明を設定（オーナーのみ）
     */
    function setDescription(string memory _description) external onlyOwner {
        description = _description;
        emit MetadataUpdated("description", _description);
    }
    
    /**
     * @dev Webサイトを設定（オーナーのみ）
     */
    function setWebsite(string memory _website) external onlyOwner {
        website = _website;
        emit MetadataUpdated("website", _website);
    }
    
    /**
     * @dev Twitterを設定（オーナーのみ）
     */
    function setTwitter(string memory _twitter) external onlyOwner {
        twitter = _twitter;
        emit MetadataUpdated("twitter", _twitter);
    }
    
    /**
     * @dev Telegramを設定（オーナーのみ）
     */
    function setTelegram(string memory _telegram) external onlyOwner {
        telegram = _telegram;
        emit MetadataUpdated("telegram", _telegram);
    }
    
    /**
     * @dev Discordを設定（オーナーのみ）
     */
    function setDiscord(string memory _discord) external onlyOwner {
        discord = _discord;
        emit MetadataUpdated("discord", _discord);
    }
    
    /**
     * @dev 全メタデータを一括設定（オーナーのみ）
     */
    function setAllMetadata(
        string memory _logoUrl,
        string memory _description,
        string memory _website,
        string memory _twitter,
        string memory _telegram,
        string memory _discord
    ) external onlyOwner {
        logoUrl = _logoUrl;
        description = _description;
        website = _website;
        twitter = _twitter;
        telegram = _telegram;
        discord = _discord;
        
        emit MetadataUpdated("all", "updated");
    }
    
    /**
     * @dev 全メタデータを取得
     */
    function getMetadata() external view returns (
        string memory _logoUrl,
        string memory _description,
        string memory _website,
        string memory _twitter,
        string memory _telegram,
        string memory _discord
    ) {
        return (logoUrl, description, website, twitter, telegram, discord);
    }
    
    // ============ Override Required Functions ============
    
    function _update(address from, address to, uint256 value)
        internal
        override(ERC20, ERC20Pausable)
    {
        super._update(from, to, value);
    }
}

interface IERC20Burnable {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function burn(uint256 amount) external;
    function balanceOf(address account) external view returns (uint256);
}

// VBCGなどburn機能のないトークン用
interface IERC20Basic {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

/**
 * @title TokenFactoryV2
 * @dev Enhanced Factory contract for creating ERC20 tokens on VirBiCoin Launchpad
 * 
 * 新機能:
 * - 🔥 Burn機能: burn(amount) と burnFrom(account, amount)
 * - ⏸️ Pausable: 緊急時にトランスファーを一時停止
 * - 🔒 Ownable: トークン作成者がオーナーとして管理
 * - 📝 メタデータ: ロゴURL、説明、Webサイト、SNSリンク
 * - 💎 VBCG手数料: VBCGトークンで手数料を支払い可能（20%割引 + dead addressへ送付）
 */
contract TokenFactoryV2 is Ownable {
    struct TokenInfo {
        address creator;
        string name;
        string symbol;
        uint8 decimals;
        uint256 totalSupply;
        uint256 createdAt;
        // V2で追加
        string logoUrl;
        string description;
        string website;
    }

    address[] public tokens;
    mapping(address => TokenInfo) public tokenInfo;
    mapping(address => bool) public isFactoryToken;
    mapping(address => address[]) public creatorTokens;
    uint256 public creationFee;
    
    // VBCG手数料関連
    address public vbcgToken;
    uint256 public vbcgCreationFee;
    uint256 public totalVbcgBurned;
    
    // Dead address (VBCGはburn機能がないのでここへ送付)
    address public constant DEAD_ADDRESS = 0x000000000000000000000000000000000000dEaD;

    event TokenCreated(
        address indexed token,
        address indexed creator,
        string name,
        string symbol,
        uint8 decimals,
        uint256 totalSupply
    );
    
    event TokenCreatedWithMetadata(
        address indexed token,
        address indexed creator,
        string name,
        string symbol,
        string logoUrl,
        string website
    );
    
    event TokenCreatedWithVBCG(
        address indexed token,
        address indexed creator,
        string name,
        string symbol,
        uint256 vbcgPaid,
        uint256 vbcgBurned
    );
    
    event CreationFeeUpdated(uint256 oldFee, uint256 newFee);
    event VBCGFeeUpdated(uint256 oldFee, uint256 newFee);
    event VBCGTokenUpdated(address oldToken, address newToken);
    event FeesWithdrawn(address indexed to, uint256 amount);

    constructor(uint256 _creationFee) Ownable(msg.sender) {
        creationFee = _creationFee;
        // デフォルトVBCG手数料: 1000 VBCG（VBC手数料の20%割引相当）
        vbcgCreationFee = 1000 * 10**18;
    }

    /**
     * @dev シンプルなトークン作成（V1互換）
     */
    function createToken(
        string memory name,
        string memory symbol,
        uint8 decimals_,
        uint256 totalSupply_
    ) external payable returns (address token) {
        return _createToken(name, symbol, decimals_, totalSupply_, "", "", "");
    }
    
    /**
     * @dev メタデータ付きトークン作成
     */
    function createTokenWithMetadata(
        string memory name,
        string memory symbol,
        uint8 decimals_,
        uint256 totalSupply_,
        string memory logoUrl_,
        string memory description_,
        string memory website_
    ) external payable returns (address token) {
        return _createToken(name, symbol, decimals_, totalSupply_, logoUrl_, description_, website_);
    }
    
    /**
     * @dev VBCG手数料でトークン作成（VBC手数料より20%割引）
     * ユーザーは事前にVBCGをapproveする必要があります
     * 支払われたVBCGは全額burnされます
     */
    function createTokenWithVBCG(
        string memory name,
        string memory symbol,
        uint8 decimals_,
        uint256 totalSupply_
    ) external returns (address token) {
        return _createTokenWithVBCG(name, symbol, decimals_, totalSupply_, "", "", "");
    }
    
    /**
     * @dev VBCG手数料でメタデータ付きトークン作成
     */
    function createTokenWithVBCGAndMetadata(
        string memory name,
        string memory symbol,
        uint8 decimals_,
        uint256 totalSupply_,
        string memory logoUrl_,
        string memory description_,
        string memory website_
    ) external returns (address token) {
        return _createTokenWithVBCG(name, symbol, decimals_, totalSupply_, logoUrl_, description_, website_);
    }
    
    /**
     * @dev VBCG内部トークン作成関数
     */
    function _createTokenWithVBCG(
        string memory name,
        string memory symbol,
        uint8 decimals_,
        uint256 totalSupply_,
        string memory logoUrl_,
        string memory description_,
        string memory website_
    ) internal returns (address token) {
        require(vbcgToken != address(0), "VBCG token not configured");
        require(vbcgCreationFee > 0, "VBCG fee not set");
        require(bytes(name).length > 0, "Name cannot be empty");
        require(bytes(symbol).length > 0 && bytes(symbol).length <= 11, "Symbol must be 1-11 characters");
        require(decimals_ <= 18, "Decimals must be <= 18");
        require(totalSupply_ > 0, "Total supply must be > 0");
        
        // VBCGをこのコントラクトに転送してからDEAD_ADDRESSへ送付（実質burn）
        IERC20Basic vbcg = IERC20Basic(vbcgToken);
        require(vbcg.transferFrom(msg.sender, DEAD_ADDRESS, vbcgCreationFee), "VBCG transfer failed");
        
        // burn済みとしてカウント
        totalVbcgBurned += vbcgCreationFee;

        LaunchpadTokenV2 newToken = new LaunchpadTokenV2(
            name,
            symbol,
            decimals_,
            totalSupply_,
            msg.sender,
            logoUrl_,
            description_,
            website_
        );

        token = address(newToken);
        
        tokens.push(token);
        tokenInfo[token] = TokenInfo({
            creator: msg.sender,
            name: name,
            symbol: symbol,
            decimals: decimals_,
            totalSupply: totalSupply_,
            createdAt: block.timestamp,
            logoUrl: logoUrl_,
            description: description_,
            website: website_
        });
        isFactoryToken[token] = true;
        creatorTokens[msg.sender].push(token);

        emit TokenCreated(token, msg.sender, name, symbol, decimals_, totalSupply_);
        emit TokenCreatedWithVBCG(token, msg.sender, name, symbol, vbcgCreationFee, vbcgCreationFee);
        
        if (bytes(logoUrl_).length > 0 || bytes(website_).length > 0) {
            emit TokenCreatedWithMetadata(token, msg.sender, name, symbol, logoUrl_, website_);
        }
    }
    
    /**
     * @dev 内部トークン作成関数
     */
    function _createToken(
        string memory name,
        string memory symbol,
        uint8 decimals_,
        uint256 totalSupply_,
        string memory logoUrl_,
        string memory description_,
        string memory website_
    ) internal returns (address token) {
        require(bytes(name).length > 0, "Name cannot be empty");
        require(bytes(symbol).length > 0 && bytes(symbol).length <= 11, "Symbol must be 1-11 characters");
        require(decimals_ <= 18, "Decimals must be <= 18");
        require(totalSupply_ > 0, "Total supply must be > 0");
        require(msg.value >= creationFee, "Insufficient creation fee");

        LaunchpadTokenV2 newToken = new LaunchpadTokenV2(
            name,
            symbol,
            decimals_,
            totalSupply_,
            msg.sender,
            logoUrl_,
            description_,
            website_
        );

        token = address(newToken);
        
        tokens.push(token);
        tokenInfo[token] = TokenInfo({
            creator: msg.sender,
            name: name,
            symbol: symbol,
            decimals: decimals_,
            totalSupply: totalSupply_,
            createdAt: block.timestamp,
            logoUrl: logoUrl_,
            description: description_,
            website: website_
        });
        isFactoryToken[token] = true;
        creatorTokens[msg.sender].push(token);

        if (msg.value > creationFee) {
            payable(msg.sender).transfer(msg.value - creationFee);
        }

        emit TokenCreated(token, msg.sender, name, symbol, decimals_, totalSupply_);
        
        if (bytes(logoUrl_).length > 0 || bytes(website_).length > 0) {
            emit TokenCreatedWithMetadata(token, msg.sender, name, symbol, logoUrl_, website_);
        }
    }

    // ============ View Functions ============
    
    function getTokenCount() external view returns (uint256) {
        return tokens.length;
    }

    function getAllTokens() external view returns (address[] memory) {
        return tokens;
    }

    function getTokensByCreator(address creator) external view returns (address[] memory) {
        return creatorTokens[creator];
    }
    
    /**
     * @dev トークン情報を詳細取得
     */
    function getTokenDetails(address token) external view returns (
        address creator,
        string memory name,
        string memory symbol,
        uint8 tokenDecimals,
        uint256 totalSupply,
        uint256 createdAt,
        string memory logoUrl,
        string memory description,
        string memory website
    ) {
        TokenInfo memory info = tokenInfo[token];
        return (
            info.creator,
            info.name,
            info.symbol,
            info.decimals,
            info.totalSupply,
            info.createdAt,
            info.logoUrl,
            info.description,
            info.website
        );
    }
    
    /**
     * @dev 最新のトークンを取得
     */
    function getLatestTokens(uint256 count) external view returns (address[] memory) {
        uint256 total = tokens.length;
        if (count > total) count = total;
        
        address[] memory result = new address[](count);
        for (uint256 i = 0; i < count; i++) {
            result[i] = tokens[total - 1 - i];
        }
        return result;
    }

    // ============ Admin Functions ============
    
    function setCreationFee(uint256 _newFee) external onlyOwner {
        uint256 oldFee = creationFee;
        creationFee = _newFee;
        emit CreationFeeUpdated(oldFee, _newFee);
    }
    
    /**
     * @dev VBCGトークンアドレスを設定
     */
    function setVBCGToken(address _vbcgToken) external onlyOwner {
        require(_vbcgToken != address(0), "Invalid VBCG address");
        address oldToken = vbcgToken;
        vbcgToken = _vbcgToken;
        emit VBCGTokenUpdated(oldToken, _vbcgToken);
    }
    
    /**
     * @dev VBCG手数料を設定
     */
    function setVBCGCreationFee(uint256 _newFee) external onlyOwner {
        uint256 oldFee = vbcgCreationFee;
        vbcgCreationFee = _newFee;
        emit VBCGFeeUpdated(oldFee, _newFee);
    }
    
    /**
     * @dev VBCG手数料情報を取得
     */
    function getVBCGFeeInfo() external view returns (
        address token,
        uint256 fee,
        uint256 burned
    ) {
        return (vbcgToken, vbcgCreationFee, totalVbcgBurned);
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
