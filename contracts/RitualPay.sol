// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";

/// @title RitualPay — confidential AI-agent payroll (Zama FHE, ERC-7984)
/// @notice Employer pays agents in cUSDCMock on BSC testnet. Salary amounts
///         are euint64 ciphertexts: the chain sees parties + timing, never
///         the nominal. An encrypted salary cap is enforced with FHE —
///         over-cap payments become an encrypted 0 transfer instead of a
///         revert that would leak information. Only the employer, the paid
///         agent, and an explicitly granted auditor can decrypt amounts
///         (selective disclosure via ACL + relayer user decryption).
contract RitualPay is ZamaBscConfig {
    /// @notice Official Zama cUSDCMock (ERC-7984) on BSC testnet, 6 decimals,
    ///         underlying USDCMock 0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC.
    IERC7984 public constant TOKEN =
        IERC7984(0xbD875FBC6048461f703691793049Da082CeF9e78);

    address public employer;
    euint64 private _salaryCap;
    mapping(address => euint64) private _totalPaid;
    mapping(address => euint64) private _lastPaid;
    /// @notice v3 encrypted payslips: one record per payment, so a slip
    ///         decrypts THAT payment's amount (over-cap slip shows 0),
    ///         not the agent's current total.
    struct Payslip { address agent; uint256 blockNumber; euint64 amount; }
    mapping(uint256 => Payslip) private _payslips;
    uint256 public paymentCount;

    event PayrollSent(address indexed agent, uint256 indexed paymentId);
    event SalaryCapSet();
    event AuditorGranted(address indexed agent, address indexed auditor);

    modifier onlyEmployer() {
        require(msg.sender == employer, "only employer");
        _;
    }

    constructor() {
        employer = msg.sender;
    }

    /// @notice Set the encrypted per-payment salary cap.
    function setSalaryCap(externalEuint64 encCap, bytes calldata proof) external onlyEmployer {
        _salaryCap = FHE.fromExternal(encCap, proof);
        FHE.allowThis(_salaryCap);
        FHE.allow(_salaryCap, employer);
        emit SalaryCapSet();
    }

    /// @notice Pay `agent` an encrypted salary. Requires this contract to be
    ///         an ERC-7984 operator of the employer on cUSDCMock.
    /// @return transferred encrypted amount actually transferred (0 if over cap
    ///         or employer balance insufficient — branchless, no leak).
    function pay(address agent, externalEuint64 encAmount, bytes calldata proof)
        external
        onlyEmployer
        returns (euint64 transferred)
    {
        return _pay(agent, FHE.fromExternal(encAmount, proof));
    }

    /// @notice Payday: pay 2-10 agents in ONE transaction. All salaries
    ///         are encrypted in a single Zama input proof; each row is
    ///         capped by the same encrypted salary cap (over-cap row
    ///         settles encrypted 0, the rest of the batch still pays).
    function payBatch(
        address[] calldata agents,
        externalEuint64[] calldata encAmounts,
        bytes calldata proof
    ) external onlyEmployer {
        require(agents.length >= 2 && agents.length <= 10, "batch 2-10");
        require(agents.length == encAmounts.length, "length mismatch");
        for (uint256 i = 0; i < agents.length; i++) {
            _pay(agents[i], FHE.fromExternal(encAmounts[i], proof));
        }
    }

    function _pay(address agent, euint64 amount) internal returns (euint64 transferred) {
        require(agent != address(0), "zero agent");
        euint64 capped = FHE.select(
            FHE.le(amount, _salaryCap), amount, FHE.asEuint64(0)
        );
        FHE.allowTransient(capped, address(TOKEN));
        transferred = TOKEN.confidentialTransferFrom(employer, agent, capped);

        _lastPaid[agent] = transferred;
        _totalPaid[agent] = FHE.isInitialized(_totalPaid[agent])
            ? FHE.add(_totalPaid[agent], transferred)
            : transferred;
        FHE.allowThis(_lastPaid[agent]);
        FHE.allowThis(_totalPaid[agent]);
        FHE.allow(_lastPaid[agent], employer);
        FHE.allow(_lastPaid[agent], agent);
        FHE.allow(_totalPaid[agent], employer);
        FHE.allow(_totalPaid[agent], agent);

        paymentCount += 1;
        _payslips[paymentCount] = Payslip(agent, block.number, transferred);
        FHE.allowThis(_payslips[paymentCount].amount);
        FHE.allow(_payslips[paymentCount].amount, employer);
        FHE.allow(_payslips[paymentCount].amount, agent);
        emit PayrollSent(agent, paymentCount);
    }

    /// @notice Selective disclosure: let `auditor` decrypt one agent's totals.
    function grantAuditor(address agent, address auditor) external onlyEmployer {
        require(FHE.isInitialized(_totalPaid[agent]), "no payments");
        FHE.allow(_totalPaid[agent], auditor);
        FHE.allow(_lastPaid[agent], auditor);
        emit AuditorGranted(agent, auditor);
    }

    /// @notice Encrypted payslip for one payment: agent, block, amount handle.
    function payslip(uint256 paymentId)
        external view returns (address agent, uint256 blockNumber, euint64 amount)
    {
        Payslip storage p = _payslips[paymentId];
        return (p.agent, p.blockNumber, p.amount);
    }

    function salaryCap() external view returns (euint64) { return _salaryCap; }
    function totalPaid(address agent) external view returns (euint64) { return _totalPaid[agent]; }
    function lastPaid(address agent) external view returns (euint64) { return _lastPaid[agent]; }
}
