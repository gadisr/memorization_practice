# Use Node.js image to compile TypeScript, then switch to Python for serving
FROM node:18-alpine AS builder

# Set working directory
WORKDIR /app

# Copy package files and tsconfig
COPY package*.json ./
COPY tsconfig.json ./
COPY tailwind.config.cjs ./

# Install dependencies
RUN npm install

# Copy sources needed for TypeScript and the Tailwind content scan
COPY src/ ./src/
COPY public/ ./public/

# Compile TypeScript and the production Tailwind stylesheet
RUN npm run build

# Use Python 3.12 slim image for serving static files
FROM python:3.12-slim

# Set working directory
WORKDIR /app

# Copy the serve.py script and the optional staging password gate
COPY serve.py ./
COPY ops/staging/site_gate.py ./

# Copy the compiled JavaScript from the builder stage
COPY --from=builder /app/dist ./dist

# Copy public directory, then overlay the compiled Tailwind CSS from the builder
COPY public/ ./public/
COPY --from=builder /app/public/tailwind.css ./public/tailwind.css

# Install any Python dependencies if needed
# (The serve.py script uses only standard library modules)

# Expose port 3000 (matching the serve.py configuration)
EXPOSE 3000

# Set environment variable for API base URL (can be overridden by docker-compose)
ENV API_BASE_URL=https://blindfoldcubing.com/api/v1
ENV TALLY_FORM_ID=

# Force unbuffered Python output for Docker logs
ENV PYTHONUNBUFFERED=1

# Set the command to run the development server
CMD ["python3", "serve.py"]
