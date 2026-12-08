// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title MasterChef V2
 * @notice LPトークンをステーキングしてVBCG報酬を獲得するFarmingコントラクト
 * @dev 報酬はコントラクト残高から支払われる（ミントではない）
 */
contract MasterChefV2 is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ============ 構造体 ============

    struct UserInfo {
        uint256 amount;      // ステーキング量
        uint256 rewardDebt;  // 報酬債務
    }

    struct PoolInfo {
        IERC20 lpToken;           // LPトークンアドレス
        uint256 allocPoint;       // このプールの割り当てポイント
        uint256 lastRewardBlock;  // 最後に報酬計算したブロック
        uint256 accRewardPerShare; // 1LPあたりの累積報酬 (1e12精度)
        uint256 totalStaked;      // プールの総ステーキング量
        string name;              // プール名
    }

    // ============ 状態変数 ============

    IERC20 public immutable rewardToken;  // 報酬トークン（VBCG）
    uint256 public rewardPerBlock;        // ブロックあたりの報酬
    uint256 public startBlock;            // 報酬開始ブロック

    PoolInfo[] public poolInfo;           // プール情報配列
    mapping(uint256 => mapping(address => UserInfo)) public userInfo; // ユーザー情報

    uint256 public totalAllocPoint;       // 全プールの割り当て合計

    uint256 private constant ACC_PRECISION = 1e12;

    // ============ イベント ============

    event Deposit(address indexed user, uint256 indexed pid, uint256 amount);
    event Withdraw(address indexed user, uint256 indexed pid, uint256 amount);
    event Harvest(address indexed user, uint256 indexed pid, uint256 amount);
    event EmergencyWithdraw(address indexed user, uint256 indexed pid, uint256 amount);
    event PoolAdded(uint256 indexed pid, address lpToken, uint256 allocPoint, string name);
    event PoolSet(uint256 indexed pid, uint256 allocPoint);
    event RewardPerBlockUpdated(uint256 oldRate, uint256 newRate);

    // ============ コンストラクタ ============

    constructor(
        IERC20 _rewardToken,
        uint256 _rewardPerBlock,
        uint256 _startBlock
    ) Ownable(msg.sender) {
        rewardToken = _rewardToken;
        rewardPerBlock = _rewardPerBlock;
        startBlock = _startBlock;
    }

    // ============ View関数 ============

    function poolLength() external view returns (uint256) {
        return poolInfo.length;
    }

    function getPoolInfo(uint256 _pid) external view returns (
        address lpToken,
        uint256 allocPoint,
        uint256 lastRewardBlock,
        uint256 accRewardPerShare,
        string memory name,
        uint256 totalStaked
    ) {
        PoolInfo storage pool = poolInfo[_pid];
        return (
            address(pool.lpToken),
            pool.allocPoint,
            pool.lastRewardBlock,
            pool.accRewardPerShare,
            pool.name,
            pool.totalStaked
        );
    }

    function getUserInfo(uint256 _pid, address _user) external view returns (
        uint256 amount,
        uint256 rewardDebt
    ) {
        UserInfo storage user = userInfo[_pid][_user];
        return (user.amount, user.rewardDebt);
    }

    /**
     * @notice ユーザーの獲得可能な報酬を計算
     */
    function pendingReward(uint256 _pid, address _user) external view returns (uint256) {
        PoolInfo storage pool = poolInfo[_pid];
        UserInfo storage user = userInfo[_pid][_user];
        
        uint256 accRewardPerShare = pool.accRewardPerShare;
        uint256 lpSupply = pool.totalStaked;
        
        if (block.number > pool.lastRewardBlock && lpSupply != 0 && totalAllocPoint > 0) {
            uint256 blocks = block.number - pool.lastRewardBlock;
            uint256 reward = (blocks * rewardPerBlock * pool.allocPoint) / totalAllocPoint;
            accRewardPerShare += (reward * ACC_PRECISION) / lpSupply;
        }
        
        return (user.amount * accRewardPerShare) / ACC_PRECISION - user.rewardDebt;
    }

    /**
     * @notice コントラクトの報酬残高を確認
     */
    function rewardBalance() external view returns (uint256) {
        return rewardToken.balanceOf(address(this));
    }

    // ============ Owner関数 ============

    /**
     * @notice 新しいプールを追加
     */
    function add(
        uint256 _allocPoint,
        IERC20 _lpToken,
        bool _withUpdate,
        string calldata _name
    ) external onlyOwner {
        if (_withUpdate) {
            massUpdatePools();
        }
        
        uint256 lastRewardBlock = block.number > startBlock ? block.number : startBlock;
        totalAllocPoint += _allocPoint;
        
        poolInfo.push(PoolInfo({
            lpToken: _lpToken,
            allocPoint: _allocPoint,
            lastRewardBlock: lastRewardBlock,
            accRewardPerShare: 0,
            totalStaked: 0,
            name: _name
        }));
        
        emit PoolAdded(poolInfo.length - 1, address(_lpToken), _allocPoint, _name);
    }

    /**
     * @notice プールの割り当てポイントを変更
     */
    function set(uint256 _pid, uint256 _allocPoint, bool _withUpdate) external onlyOwner {
        if (_withUpdate) {
            massUpdatePools();
        }
        
        totalAllocPoint = totalAllocPoint - poolInfo[_pid].allocPoint + _allocPoint;
        poolInfo[_pid].allocPoint = _allocPoint;
        
        emit PoolSet(_pid, _allocPoint);
    }

    /**
     * @notice ブロックあたりの報酬を変更
     */
    function setRewardPerBlock(uint256 _rewardPerBlock) external onlyOwner {
        massUpdatePools();
        emit RewardPerBlockUpdated(rewardPerBlock, _rewardPerBlock);
        rewardPerBlock = _rewardPerBlock;
    }

    /**
     * @notice 緊急時に報酬トークンを回収
     */
    function emergencyRewardWithdraw(uint256 _amount) external onlyOwner {
        uint256 balance = rewardToken.balanceOf(address(this));
        uint256 withdrawAmount = _amount > balance ? balance : _amount;
        rewardToken.safeTransfer(msg.sender, withdrawAmount);
    }

    // ============ ユーザー関数 ============

    /**
     * @notice LPトークンをステーキング
     */
    function deposit(uint256 _pid, uint256 _amount) external nonReentrant {
        PoolInfo storage pool = poolInfo[_pid];
        UserInfo storage user = userInfo[_pid][msg.sender];
        
        updatePool(_pid);
        
        // 既存の報酬を収穫
        if (user.amount > 0) {
            uint256 pending = (user.amount * pool.accRewardPerShare) / ACC_PRECISION - user.rewardDebt;
            if (pending > 0) {
                _safeRewardTransfer(msg.sender, pending);
                emit Harvest(msg.sender, _pid, pending);
            }
        }
        
        // 新しいLPを預け入れ
        if (_amount > 0) {
            uint256 balanceBefore = pool.lpToken.balanceOf(address(this));
            pool.lpToken.safeTransferFrom(msg.sender, address(this), _amount);
            uint256 received = pool.lpToken.balanceOf(address(this)) - balanceBefore;
            
            user.amount += received;
            pool.totalStaked += received;
        }
        
        user.rewardDebt = (user.amount * pool.accRewardPerShare) / ACC_PRECISION;
        
        emit Deposit(msg.sender, _pid, _amount);
    }

    /**
     * @notice LPトークンを引き出し
     */
    function withdraw(uint256 _pid, uint256 _amount) external nonReentrant {
        PoolInfo storage pool = poolInfo[_pid];
        UserInfo storage user = userInfo[_pid][msg.sender];
        
        require(user.amount >= _amount, "withdraw: insufficient balance");
        
        updatePool(_pid);
        
        // 報酬を収穫
        uint256 pending = (user.amount * pool.accRewardPerShare) / ACC_PRECISION - user.rewardDebt;
        if (pending > 0) {
            _safeRewardTransfer(msg.sender, pending);
            emit Harvest(msg.sender, _pid, pending);
        }
        
        // LPを引き出し
        if (_amount > 0) {
            user.amount -= _amount;
            pool.totalStaked -= _amount;
            pool.lpToken.safeTransfer(msg.sender, _amount);
        }
        
        user.rewardDebt = (user.amount * pool.accRewardPerShare) / ACC_PRECISION;
        
        emit Withdraw(msg.sender, _pid, _amount);
    }

    /**
     * @notice 報酬のみを収穫
     */
    function harvest(uint256 _pid) external nonReentrant {
        PoolInfo storage pool = poolInfo[_pid];
        UserInfo storage user = userInfo[_pid][msg.sender];
        
        updatePool(_pid);
        
        uint256 pending = (user.amount * pool.accRewardPerShare) / ACC_PRECISION - user.rewardDebt;
        require(pending > 0, "harvest: nothing to harvest");
        
        user.rewardDebt = (user.amount * pool.accRewardPerShare) / ACC_PRECISION;
        
        _safeRewardTransfer(msg.sender, pending);
        
        emit Harvest(msg.sender, _pid, pending);
    }

    /**
     * @notice 複数プールの報酬を一括収穫
     */
    function harvestMultiple(uint256[] calldata _pids) external nonReentrant {
        uint256 totalPending;
        
        for (uint256 i = 0; i < _pids.length; i++) {
            uint256 pid = _pids[i];
            PoolInfo storage pool = poolInfo[pid];
            UserInfo storage user = userInfo[pid][msg.sender];
            
            updatePool(pid);
            
            uint256 pending = (user.amount * pool.accRewardPerShare) / ACC_PRECISION - user.rewardDebt;
            if (pending > 0) {
                totalPending += pending;
                emit Harvest(msg.sender, pid, pending);
            }
            
            user.rewardDebt = (user.amount * pool.accRewardPerShare) / ACC_PRECISION;
        }
        
        if (totalPending > 0) {
            _safeRewardTransfer(msg.sender, totalPending);
        }
    }

    /**
     * @notice 緊急引き出し（報酬なし）
     */
    function emergencyWithdraw(uint256 _pid) external nonReentrant {
        PoolInfo storage pool = poolInfo[_pid];
        UserInfo storage user = userInfo[_pid][msg.sender];
        
        uint256 amount = user.amount;
        require(amount > 0, "emergencyWithdraw: nothing to withdraw");
        
        user.amount = 0;
        user.rewardDebt = 0;
        pool.totalStaked -= amount;
        
        pool.lpToken.safeTransfer(msg.sender, amount);
        
        emit EmergencyWithdraw(msg.sender, _pid, amount);
    }

    // ============ 内部関数 ============

    /**
     * @notice プールの報酬を更新
     */
    function updatePool(uint256 _pid) public {
        PoolInfo storage pool = poolInfo[_pid];
        
        if (block.number <= pool.lastRewardBlock) {
            return;
        }
        
        uint256 lpSupply = pool.totalStaked;
        if (lpSupply == 0 || totalAllocPoint == 0) {
            pool.lastRewardBlock = block.number;
            return;
        }
        
        uint256 blocks = block.number - pool.lastRewardBlock;
        uint256 reward = (blocks * rewardPerBlock * pool.allocPoint) / totalAllocPoint;
        
        pool.accRewardPerShare += (reward * ACC_PRECISION) / lpSupply;
        pool.lastRewardBlock = block.number;
    }

    /**
     * @notice 全プールを更新
     */
    function massUpdatePools() public {
        uint256 length = poolInfo.length;
        for (uint256 pid = 0; pid < length; pid++) {
            updatePool(pid);
        }
    }

    /**
     * @notice 安全な報酬転送（残高不足時は残高全額を転送）
     */
    function _safeRewardTransfer(address _to, uint256 _amount) internal {
        uint256 rewardBal = rewardToken.balanceOf(address(this));
        if (_amount > rewardBal) {
            rewardToken.safeTransfer(_to, rewardBal);
        } else {
            rewardToken.safeTransfer(_to, _amount);
        }
    }
}
