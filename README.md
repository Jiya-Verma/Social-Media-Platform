# Hearth – mini social media app

Express.js + SQLite backend, plain HTML/CSS/JS frontend.

## Run
    npm install
    npm start        # http://localhost:3000

Set `JWT_SECRET` (and optionally `PORT`) as environment variables for anything beyond local use.

## Features
- Accounts: register / log in (bcrypt-hashed passwords, JWT sessions)
- User profiles: bio, post count, follower / following counts
- Posts (280 chars) and comments, delete your own posts
- Likes (toggle), follow / unfollow, Latest / Following / Popular feeds
- #hashtags (clickable, with a Trending list), @mentions, image posts via link
- People search, suggested follows, avatars, dark mode, toast notifications

## Database (social.db, created automatically)
users · posts · comments · likes · followers
