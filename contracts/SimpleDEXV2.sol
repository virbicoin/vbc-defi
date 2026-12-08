// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

// ============================================================================
// SimplePairV2 - ERC20完全準拠の流動性プールコントラクト
// approve/allowance/transferFrom を追加してMasterChef対応
// ============================================================================

interface IERC20 {
    function totalSupply() external view returns (uint256);
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function allowance(address owner, address spender) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

interface IWVBC {
    function deposit() external payable;
    function withdraw(uint256 amount) external;
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

// ============================================================================
// SimplePairV2 - ERC20完全準拠LPトークン
// ============================================================================
contract SimplePairV2 {
    // ============ ERC20メタデータ ============
    string public constant name = "Simple LP Token V2";
    string public constant symbol = "SLP-V2";
    uint8 public constant decimals = 18;
    
    // ============ ペア情報 ============
    address public factory;
    address public token0;
    address public token1;
    
    uint256 public reserve0;
    uint256 public reserve1;
    
    // ============ ERC20状態変数 ============
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;  // 追加！
    
    uint256 private constant MINIMUM_LIQUIDITY = 1000;
    
    // ============ イベント ============
    event Mint(address indexed sender, uint256 amount0, uint256 amount1);
    event Burn(address indexed sender, uint256 amount0, uint256 amount1, address indexed to);
    event Swap(address indexed sender, uint256 amount0In, uint256 amount1In, uint256 amount0Out, uint256 amount1Out, address indexed to);
    event Sync(uint256 reserve0, uint256 reserve1);
    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);  // 追加！
    
    // ============ コンストラクタ ============
    constructor() {
        factory = msg.sender;
    }
    
    function initialize(address _token0, address _token1) external {
        require(msg.sender == factory, "FORBIDDEN");
        token0 = _token0;
        token1 = _token1;
    }
    
    // ============ 内部関数 ============
    function _mint(address to, uint256 value) internal {
        totalSupply += value;
        balanceOf[to] += value;
        emit Transfer(address(0), to, value);
    }
    
    function _burn(address from, uint256 value) internal {
        balanceOf[from] -= value;
        totalSupply -= value;
        emit Transfer(from, address(0), value);
    }
    
    // ============ ERC20関数 ============
    
    /**
     * @notice トークンを転送
     */
    function transfer(address to, uint256 value) external returns (bool) {
        require(to != address(0), "TRANSFER_TO_ZERO");
        require(balanceOf[msg.sender] >= value, "INSUFFICIENT_BALANCE");
        
        balanceOf[msg.sender] -= value;
        balanceOf[to] += value;
        emit Transfer(msg.sender, to, value);
        return true;
    }
    
    /**
     * @notice スペンダーに使用許可を与える（MasterChef対応の重要関数）
     */
    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }
    
    /**
     * @notice 許可されたトークンを転送（MasterChef対応の重要関数）
     */
    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        require(to != address(0), "TRANSFER_TO_ZERO");
        require(balanceOf[from] >= value, "INSUFFICIENT_BALANCE");
        
        // 無制限承認の場合はallowanceを減らさない
        if (allowance[from][msg.sender] != type(uint256).max) {
            require(allowance[from][msg.sender] >= value, "INSUFFICIENT_ALLOWANCE");
            allowance[from][msg.sender] -= value;
        }
        
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
        return true;
    }
    
    // ============ DEX関数 ============
    
    function getReserves() public view returns (uint256 _reserve0, uint256 _reserve1) {
        _reserve0 = reserve0;
        _reserve1 = reserve1;
    }
    
    function _update(uint256 balance0, uint256 balance1) private {
        reserve0 = balance0;
        reserve1 = balance1;
        emit Sync(reserve0, reserve1);
    }
    
    /**
     * @notice 流動性を追加してLPトークンをmint
     */
    function mint(address to) external returns (uint256 liquidity) {
        uint256 balance0 = IERC20(token0).balanceOf(address(this));
        uint256 balance1 = IERC20(token1).balanceOf(address(this));
        uint256 amount0 = balance0 - reserve0;
        uint256 amount1 = balance1 - reserve1;
        
        if (totalSupply == 0) {
            liquidity = sqrt(amount0 * amount1) - MINIMUM_LIQUIDITY;
            _mint(address(0), MINIMUM_LIQUIDITY); // 永久ロック
        } else {
            liquidity = min((amount0 * totalSupply) / reserve0, (amount1 * totalSupply) / reserve1);
        }
        
        require(liquidity > 0, "INSUFFICIENT_LIQUIDITY_MINTED");
        _mint(to, liquidity);
        _update(balance0, balance1);
        emit Mint(msg.sender, amount0, amount1);
    }
    
    /**
     * @notice LPトークンをburnして流動性を引き出し
     */
    function burn(address to) external returns (uint256 amount0, uint256 amount1) {
        uint256 balance0 = IERC20(token0).balanceOf(address(this));
        uint256 balance1 = IERC20(token1).balanceOf(address(this));
        uint256 liquidity = balanceOf[address(this)];
        
        amount0 = (liquidity * balance0) / totalSupply;
        amount1 = (liquidity * balance1) / totalSupply;
        require(amount0 > 0 && amount1 > 0, "INSUFFICIENT_LIQUIDITY_BURNED");
        
        _burn(address(this), liquidity);
        IERC20(token0).transfer(to, amount0);
        IERC20(token1).transfer(to, amount1);
        
        balance0 = IERC20(token0).balanceOf(address(this));
        balance1 = IERC20(token1).balanceOf(address(this));
        _update(balance0, balance1);
        emit Burn(msg.sender, amount0, amount1, to);
    }
    
    /**
     * @notice トークンをスワップ
     */
    function swap(uint256 amount0Out, uint256 amount1Out, address to) external {
        require(amount0Out > 0 || amount1Out > 0, "INSUFFICIENT_OUTPUT_AMOUNT");
        require(amount0Out < reserve0 && amount1Out < reserve1, "INSUFFICIENT_LIQUIDITY");
        
        if (amount0Out > 0) IERC20(token0).transfer(to, amount0Out);
        if (amount1Out > 0) IERC20(token1).transfer(to, amount1Out);
        
        uint256 balance0 = IERC20(token0).balanceOf(address(this));
        uint256 balance1 = IERC20(token1).balanceOf(address(this));
        
        uint256 amount0In = balance0 > reserve0 - amount0Out ? balance0 - (reserve0 - amount0Out) : 0;
        uint256 amount1In = balance1 > reserve1 - amount1Out ? balance1 - (reserve1 - amount1Out) : 0;
        require(amount0In > 0 || amount1In > 0, "INSUFFICIENT_INPUT_AMOUNT");
        
        // 0.3% 手数料チェック
        uint256 balance0Adjusted = balance0 * 1000 - amount0In * 3;
        uint256 balance1Adjusted = balance1 * 1000 - amount1In * 3;
        require(balance0Adjusted * balance1Adjusted >= reserve0 * reserve1 * 1000000, "K");
        
        _update(balance0, balance1);
        emit Swap(msg.sender, amount0In, amount1In, amount0Out, amount1Out, to);
    }
    
    // ============ ユーティリティ関数 ============
    
    function sqrt(uint256 y) internal pure returns (uint256 z) {
        if (y > 3) {
            z = y;
            uint256 x = y / 2 + 1;
            while (x < z) {
                z = x;
                x = (y / x + x) / 2;
            }
        } else if (y != 0) {
            z = 1;
        }
    }
    
    function min(uint256 x, uint256 y) internal pure returns (uint256) {
        return x < y ? x : y;
    }
}

// ============================================================================
// SimpleFactoryV2 - ペア作成コントラクト
// ============================================================================
contract SimpleFactoryV2 {
    address public owner;
    
    mapping(address => mapping(address => address)) public getPair;
    address[] public allPairs;
    
    event PairCreated(address indexed token0, address indexed token1, address pair, uint256 pairCount);
    
    constructor() {
        owner = msg.sender;
    }
    
    function allPairsLength() external view returns (uint256) {
        return allPairs.length;
    }
    
    function createPair(address tokenA, address tokenB) external returns (address pair) {
        require(tokenA != tokenB, "IDENTICAL_ADDRESSES");
        (address token0, address token1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
        require(token0 != address(0), "ZERO_ADDRESS");
        require(getPair[token0][token1] == address(0), "PAIR_EXISTS");
        
        // CREATE（通常のコントラクト作成）を使用
        SimplePairV2 newPair = new SimplePairV2();
        pair = address(newPair);
        
        SimplePairV2(pair).initialize(token0, token1);
        getPair[token0][token1] = pair;
        getPair[token1][token0] = pair;
        allPairs.push(pair);
        
        emit PairCreated(token0, token1, pair, allPairs.length);
    }
}

// ============================================================================
// SimpleRouterV2 - スワップ・流動性管理
// ============================================================================
contract SimpleRouterV2 {
    address public immutable factory;
    address public immutable WVBC;
    
    constructor(address _factory, address _wvbc) {
        factory = _factory;
        WVBC = _wvbc;
    }
    
    receive() external payable {
        require(msg.sender == WVBC, "ONLY_WVBC");
    }
    
    // ============ 流動性追加 ============
    
    function addLiquidity(
        address tokenA,
        address tokenB,
        uint256 amountADesired,
        uint256 amountBDesired,
        uint256 amountAMin,
        uint256 amountBMin,
        address to
    ) external returns (uint256 amountA, uint256 amountB, uint256 liquidity) {
        address pair = SimpleFactoryV2(factory).getPair(tokenA, tokenB);
        if (pair == address(0)) {
            pair = SimpleFactoryV2(factory).createPair(tokenA, tokenB);
        }
        
        (uint256 reserveA, uint256 reserveB) = getReserves(tokenA, tokenB);
        if (reserveA == 0 && reserveB == 0) {
            (amountA, amountB) = (amountADesired, amountBDesired);
        } else {
            uint256 amountBOptimal = quote(amountADesired, reserveA, reserveB);
            if (amountBOptimal <= amountBDesired) {
                require(amountBOptimal >= amountBMin, "INSUFFICIENT_B_AMOUNT");
                (amountA, amountB) = (amountADesired, amountBOptimal);
            } else {
                uint256 amountAOptimal = quote(amountBDesired, reserveB, reserveA);
                require(amountAOptimal <= amountADesired && amountAOptimal >= amountAMin, "INSUFFICIENT_A_AMOUNT");
                (amountA, amountB) = (amountAOptimal, amountBDesired);
            }
        }
        
        IERC20(tokenA).transferFrom(msg.sender, pair, amountA);
        IERC20(tokenB).transferFrom(msg.sender, pair, amountB);
        liquidity = SimplePairV2(pair).mint(to);
    }
    
    function addLiquidityVBC(
        address token,
        uint256 amountTokenDesired,
        uint256 amountTokenMin,
        uint256 amountVBCMin,
        address to
    ) external payable returns (uint256 amountToken, uint256 amountVBC, uint256 liquidity) {
        address pair = SimpleFactoryV2(factory).getPair(token, WVBC);
        if (pair == address(0)) {
            pair = SimpleFactoryV2(factory).createPair(token, WVBC);
        }
        
        (uint256 reserveToken, uint256 reserveVBC) = getReserves(token, WVBC);
        if (reserveToken == 0 && reserveVBC == 0) {
            (amountToken, amountVBC) = (amountTokenDesired, msg.value);
        } else {
            uint256 amountVBCOptimal = quote(amountTokenDesired, reserveToken, reserveVBC);
            if (amountVBCOptimal <= msg.value) {
                require(amountVBCOptimal >= amountVBCMin, "INSUFFICIENT_VBC_AMOUNT");
                (amountToken, amountVBC) = (amountTokenDesired, amountVBCOptimal);
            } else {
                uint256 amountTokenOptimal = quote(msg.value, reserveVBC, reserveToken);
                require(amountTokenOptimal <= amountTokenDesired && amountTokenOptimal >= amountTokenMin, "INSUFFICIENT_TOKEN_AMOUNT");
                (amountToken, amountVBC) = (amountTokenOptimal, msg.value);
            }
        }
        
        IERC20(token).transferFrom(msg.sender, pair, amountToken);
        IWVBC(WVBC).deposit{value: amountVBC}();
        IWVBC(WVBC).transfer(pair, amountVBC);
        liquidity = SimplePairV2(pair).mint(to);
        
        // 余ったVBCを返却
        if (msg.value > amountVBC) {
            payable(msg.sender).transfer(msg.value - amountVBC);
        }
    }
    
    // ============ 流動性削除 ============
    
    function removeLiquidity(
        address tokenA,
        address tokenB,
        uint256 liquidity,
        uint256 amountAMin,
        uint256 amountBMin,
        address to
    ) external returns (uint256 amountA, uint256 amountB) {
        address pair = SimpleFactoryV2(factory).getPair(tokenA, tokenB);
        require(pair != address(0), "PAIR_NOT_FOUND");
        
        // LPトークンをペアに送る
        SimplePairV2(pair).transferFrom(msg.sender, pair, liquidity);
        
        // burnしてトークンを受け取る
        (uint256 amount0, uint256 amount1) = SimplePairV2(pair).burn(to);
        
        (address token0,) = sortTokens(tokenA, tokenB);
        (amountA, amountB) = tokenA == token0 ? (amount0, amount1) : (amount1, amount0);
        
        require(amountA >= amountAMin, "INSUFFICIENT_A_AMOUNT");
        require(amountB >= amountBMin, "INSUFFICIENT_B_AMOUNT");
    }
    
    function removeLiquidityVBC(
        address token,
        uint256 liquidity,
        uint256 amountTokenMin,
        uint256 amountVBCMin,
        address to
    ) external returns (uint256 amountToken, uint256 amountVBC) {
        address pair = SimpleFactoryV2(factory).getPair(token, WVBC);
        require(pair != address(0), "PAIR_NOT_FOUND");
        
        // LPトークンをペアに送る
        SimplePairV2(pair).transferFrom(msg.sender, pair, liquidity);
        
        // burnしてトークンを受け取る
        (uint256 amount0, uint256 amount1) = SimplePairV2(pair).burn(address(this));
        
        (address token0,) = sortTokens(token, WVBC);
        (amountToken, amountVBC) = token == token0 ? (amount0, amount1) : (amount1, amount0);
        
        require(amountToken >= amountTokenMin, "INSUFFICIENT_TOKEN_AMOUNT");
        require(amountVBC >= amountVBCMin, "INSUFFICIENT_VBC_AMOUNT");
        
        IERC20(token).transfer(to, amountToken);
        IWVBC(WVBC).withdraw(amountVBC);
        payable(to).transfer(amountVBC);
    }
    
    // ============ スワップ ============
    
    function swapExactTokensForTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to
    ) external returns (uint256[] memory amounts) {
        amounts = getAmountsOut(amountIn, path);
        require(amounts[amounts.length - 1] >= amountOutMin, "INSUFFICIENT_OUTPUT_AMOUNT");
        
        address pair = SimpleFactoryV2(factory).getPair(path[0], path[1]);
        IERC20(path[0]).transferFrom(msg.sender, pair, amounts[0]);
        _swap(amounts, path, to);
    }
    
    function swapExactVBCForTokens(
        uint256 amountOutMin,
        address[] calldata path,
        address to
    ) external payable returns (uint256[] memory amounts) {
        require(path[0] == WVBC, "INVALID_PATH");
        amounts = getAmountsOut(msg.value, path);
        require(amounts[amounts.length - 1] >= amountOutMin, "INSUFFICIENT_OUTPUT_AMOUNT");
        
        IWVBC(WVBC).deposit{value: amounts[0]}();
        address pair = SimpleFactoryV2(factory).getPair(path[0], path[1]);
        IWVBC(WVBC).transfer(pair, amounts[0]);
        _swap(amounts, path, to);
    }
    
    function swapExactTokensForVBC(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to
    ) external returns (uint256[] memory amounts) {
        require(path[path.length - 1] == WVBC, "INVALID_PATH");
        amounts = getAmountsOut(amountIn, path);
        require(amounts[amounts.length - 1] >= amountOutMin, "INSUFFICIENT_OUTPUT_AMOUNT");
        
        address pair = SimpleFactoryV2(factory).getPair(path[0], path[1]);
        IERC20(path[0]).transferFrom(msg.sender, pair, amounts[0]);
        _swap(amounts, path, address(this));
        
        IWVBC(WVBC).withdraw(amounts[amounts.length - 1]);
        payable(to).transfer(amounts[amounts.length - 1]);
    }
    
    function _swap(uint256[] memory amounts, address[] calldata path, address _to) internal {
        for (uint256 i; i < path.length - 1; i++) {
            (address input, address output) = (path[i], path[i + 1]);
            (address token0,) = sortTokens(input, output);
            uint256 amountOut = amounts[i + 1];
            (uint256 amount0Out, uint256 amount1Out) = input == token0 ? (uint256(0), amountOut) : (amountOut, uint256(0));
            address to = i < path.length - 2 ? SimpleFactoryV2(factory).getPair(output, path[i + 2]) : _to;
            SimplePairV2(SimpleFactoryV2(factory).getPair(input, output)).swap(amount0Out, amount1Out, to);
        }
    }
    
    // ============ ヘルパー関数 ============
    
    function getReserves(address tokenA, address tokenB) public view returns (uint256 reserveA, uint256 reserveB) {
        address pair = SimpleFactoryV2(factory).getPair(tokenA, tokenB);
        if (pair == address(0)) return (0, 0);
        
        (address token0,) = sortTokens(tokenA, tokenB);
        (uint256 reserve0, uint256 reserve1) = SimplePairV2(pair).getReserves();
        (reserveA, reserveB) = tokenA == token0 ? (reserve0, reserve1) : (reserve1, reserve0);
    }
    
    function sortTokens(address tokenA, address tokenB) internal pure returns (address token0, address token1) {
        (token0, token1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
    }
    
    function quote(uint256 amountA, uint256 reserveA, uint256 reserveB) public pure returns (uint256 amountB) {
        require(amountA > 0, "INSUFFICIENT_AMOUNT");
        require(reserveA > 0 && reserveB > 0, "INSUFFICIENT_LIQUIDITY");
        amountB = (amountA * reserveB) / reserveA;
    }
    
    function getAmountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut) public pure returns (uint256 amountOut) {
        require(amountIn > 0, "INSUFFICIENT_INPUT_AMOUNT");
        require(reserveIn > 0 && reserveOut > 0, "INSUFFICIENT_LIQUIDITY");
        uint256 amountInWithFee = amountIn * 997;
        uint256 numerator = amountInWithFee * reserveOut;
        uint256 denominator = reserveIn * 1000 + amountInWithFee;
        amountOut = numerator / denominator;
    }
    
    function getAmountsOut(uint256 amountIn, address[] calldata path) public view returns (uint256[] memory amounts) {
        require(path.length >= 2, "INVALID_PATH");
        amounts = new uint256[](path.length);
        amounts[0] = amountIn;
        for (uint256 i; i < path.length - 1; i++) {
            (uint256 reserveIn, uint256 reserveOut) = getReserves(path[i], path[i + 1]);
            amounts[i + 1] = getAmountOut(amounts[i], reserveIn, reserveOut);
        }
    }
}
