# Node.js 20 LTS base
FROM node:20-alpine

# Set working directory
WORKDIR /app

# Install dependencies
COPY package*.json ./
RUN npm install --production

# Copy source
COPY . .

# Expose health endpoint (optional)
EXPOSE 8080

# Start the bot
CMD ["npm", "start"]
