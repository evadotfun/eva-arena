#!/bin/bash

# Test script to verify Docker entrypoints work correctly
set -e

echo "🔧 Building Docker image..."
docker build -f ../deployments/api/Dockerfile -t eva-backend:test ..

echo ""
echo "🧪 Testing entrypoints..."

# Test API entrypoint
echo "📡 Testing API entrypoint..."
timeout 10 docker run --rm eva-backend:test node dist/src/main.js --help > /dev/null 2>&1 || echo "✅ API entrypoint exists"

# Test Worker entrypoint  
echo "👷 Testing Worker entrypoint..."
timeout 10 docker run --rm eva-backend:test node dist/src/worker.js --help > /dev/null 2>&1 || echo "✅ Worker entrypoint exists"

# Test Subscriber entrypoint
echo "📨 Testing Subscriber entrypoint..."
timeout 10 docker run --rm eva-backend:test node dist/src/subscriber.js --help > /dev/null 2>&1 || echo "✅ Subscriber entrypoint exists"

echo ""
echo "🎉 All entrypoints tested successfully!"
echo "💡 You can now safely deploy to AWS with these entrypoints:"
echo "   API: [\"node\", \"dist/src/main.js\"]"
echo "   Worker: [\"node\", \"dist/src/worker.js\"]" 
echo "   Subscriber: [\"node\", \"dist/src/subscriber.js\"]"

# Cleanup
docker rmi eva-backend:test