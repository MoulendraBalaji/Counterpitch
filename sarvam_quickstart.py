import os
from pathlib import Path
from sarvamai import SarvamAI


def load_api_key() -> str:
    env_path = Path(__file__).resolve().parent / ".env"
    if env_path.exists():
        for line in env_path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k and k not in os.environ and v:
                os.environ[k] = v

    key = os.environ.get("SARVAM_API_KEY") or os.environ.get("SARVAM_API_SUBSCRIPTION_KEY")
    if not key:
        raise RuntimeError("Missing SARVAM_API_KEY (or SARVAM_API_SUBSCRIPTION_KEY) in .env")
    return key


def main() -> None:
    client = SarvamAI(api_subscription_key=load_api_key())
    response = client.chat.completions_v2(
        model="sarvam-105b-conversations",
        messages=[
            {"role": "user", "content": "Say hello and confirm the Sarvam API call worked in one sentence."}
        ],
    )
    print(response.choices[0].message.content)


if __name__ == "__main__":
    main()
