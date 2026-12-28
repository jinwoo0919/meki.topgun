-- 1이면 길드원 비교에 보입니다. 이 기능 전에 가입한 사람은 직접 켤 때까지 보이지 않습니다.
ALTER TABLE users ADD COLUMN shared INTEGER NOT NULL DEFAULT 0;
