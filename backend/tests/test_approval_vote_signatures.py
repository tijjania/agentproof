from eth_account import Account
from eth_account.messages import encode_defunct

from app.security import approval_vote_message, verify_signature


def _sign(account, message: str) -> str:
    signed = Account.sign_message(encode_defunct(text=message), private_key=account.key)
    return signed.signature.hex()


def test_valid_owner_signature_verifies_for_exact_vote() -> None:
    owner = Account.create()
    message = approval_vote_message("approval-1", "agent-1", "approve", owner.address)
    signature = _sign(owner, message)

    assert verify_signature(owner.address, message, signature) is True


def test_signature_cannot_be_reused_for_changed_decision_or_approval() -> None:
    owner = Account.create()
    message = approval_vote_message("approval-1", "agent-1", "approve", owner.address)
    signature = _sign(owner, message)

    changed_decision = approval_vote_message("approval-1", "agent-1", "reject", owner.address)
    changed_approval = approval_vote_message("approval-2", "agent-1", "approve", owner.address)

    assert verify_signature(owner.address, changed_decision, signature) is False
    assert verify_signature(owner.address, changed_approval, signature) is False


def test_signature_must_match_authenticated_voter_wallet() -> None:
    owner = Account.create()
    other = Account.create()
    message = approval_vote_message("approval-1", "agent-1", "approve", owner.address)
    signature = _sign(owner, message)

    assert verify_signature(other.address, message, signature) is False
