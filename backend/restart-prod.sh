#!/bin/bash

# EVA Backend 生产环境一键重启脚本
# 使用方法: ./restart-prod.sh [选项]
#   无参数      - 构建并重启所有服务
#   api         - 构建并重启 API
#   stream      - 构建并重启 Stream
#   agent       - 构建并重启 Agent
#   scanner     - 构建并重启 Scanner
#   --no-build  - 跳过构建，直接重启
#   status      - 查看所有服务状态
#   logs        - 查看所有日志
#   stop        - 停止所有服务

set -e

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# 服务名称映射
declare -A SERVICE_MAP=(
    ["api"]="eva-api"
    ["stream"]="eva-stream"
    ["agent"]="eva-agent"
    ["scanner"]="eva-scanner"
)

# 打印带颜色的消息
info() { echo -e "${BLUE}ℹ️  $1${NC}"; }
success() { echo -e "${GREEN}✅ $1${NC}"; }
warn() { echo -e "${YELLOW}⚠️  $1${NC}"; }
error() { echo -e "${RED}❌ $1${NC}"; }

# 检查 PM2 是否安装
check_pm2() {
    if ! command -v pm2 &> /dev/null; then
        error "PM2 未安装！请先运行: npm install -g pm2"
        exit 1
    fi
}

# 构建项目
build_project() {
    info "开始构建项目..."
    
    # 安装依赖（如果需要）
    if [ ! -d "node_modules" ]; then
        info "安装依赖..."
        pnpm install
    fi
    
    # 生成 Prisma Client
    info "生成 Prisma Client..."
    pnpm db:generate
    
    # 构建所有服务
    info "构建所有服务..."
    pnpm build
    
    if [ $? -eq 0 ]; then
        success "构建完成"
    else
        error "构建失败"
        exit 1
    fi
}

# 检查构建产物是否存在
check_build() {
    local files=(
        "dist/src/main.js"
        "dist/src/worker/events-stream/events-stream.js"
        "dist/src/worker/agent/agent.js"
        "dist/src/worker/events-scanner/events-scanner.js"
    )
    
    for file in "${files[@]}"; do
        if [ ! -f "$file" ]; then
            return 1
        fi
    done
    return 0
}

# 重启单个服务
restart_service() {
    local service=$1
    local pm2_name=${SERVICE_MAP[$service]}
    
    if [ -z "$pm2_name" ]; then
        error "未知服务: $service"
        echo "可用服务: api, stream, agent, scanner"
        exit 1
    fi
    
    info "重启服务: $pm2_name"
    pm2 restart "$pm2_name" --update-env || pm2 start ecosystem.config.js --only "$pm2_name"
    success "$pm2_name 重启完成"
}

# 重启所有服务
restart_all() {
    info "重启所有 EVA 服务..."
    
    # 检查是否已有服务在运行
    if pm2 list | grep -q "eva-"; then
        info "停止现有服务..."
        pm2 stop ecosystem.config.js 2>/dev/null || true
        pm2 delete ecosystem.config.js 2>/dev/null || true
    fi
    
    info "启动所有服务..."
    pm2 start ecosystem.config.js
    
    # 保存 PM2 配置
    pm2 save
    
    success "所有服务重启完成！"
    echo ""
    pm2 list
}

# 停止所有服务
stop_all() {
    info "停止所有 EVA 服务..."
    pm2 stop ecosystem.config.js 2>/dev/null || true
    pm2 delete ecosystem.config.js 2>/dev/null || true
    success "所有服务已停止"
}

# 显示服务状态
show_status() {
    info "EVA 服务状态:"
    pm2 list
}

# 显示日志
show_logs() {
    info "显示所有 EVA 服务日志 (Ctrl+C 退出)..."
    pm2 logs --lines 50
}

# 主逻辑
main() {
    cd "$(dirname "$0")"
    
    check_pm2
    
    # 解析参数
    local skip_build=false
    local service=""
    
    for arg in "$@"; do
        case "$arg" in
            "--no-build"|"-n")
                skip_build=true
                ;;
            *)
                service="$arg"
                ;;
        esac
    done
    
    case "${service:-}" in
        "")
            if [ "$skip_build" = false ]; then
                build_project
            else
                if ! check_build; then
                    error "构建产物不存在，请先运行构建或移除 --no-build 参数"
                    exit 1
                fi
                info "跳过构建..."
            fi
            restart_all
            ;;
        "api"|"stream"|"agent"|"scanner")
            if [ "$skip_build" = false ]; then
                build_project
            else
                if ! check_build; then
                    error "构建产物不存在，请先运行构建或移除 --no-build 参数"
                    exit 1
                fi
                info "跳过构建..."
            fi
            restart_service "$service"
            ;;
        "status")
            show_status
            ;;
        "logs")
            show_logs
            ;;
        "stop")
            stop_all
            ;;
        "help"|"-h"|"--help")
            echo "EVA Backend 生产环境管理脚本"
            echo ""
            echo "用法: ./restart-prod.sh [命令] [选项]"
            echo ""
            echo "命令:"
            echo "  (无参数)    构建并重启所有服务"
            echo "  api         构建并重启 API 服务"
            echo "  stream      构建并重启 Stream 服务"
            echo "  agent       构建并重启 Agent 服务"
            echo "  scanner     构建并重启 Scanner 服务"
            echo "  status      查看服务状态"
            echo "  logs        查看服务日志"
            echo "  stop        停止所有服务"
            echo "  help        显示此帮助"
            echo ""
            echo "选项:"
            echo "  --no-build, -n    跳过构建步骤"
            echo ""
            echo "示例:"
            echo "  ./restart-prod.sh              # 构建并重启所有服务"
            echo "  ./restart-prod.sh --no-build   # 跳过构建，直接重启"
            echo "  ./restart-prod.sh api -n       # 跳过构建，只重启 API"
            ;;
        *)
            error "未知命令: $service"
            echo "运行 ./restart-prod.sh help 查看帮助"
            exit 1
            ;;
    esac
}

main "$@"
