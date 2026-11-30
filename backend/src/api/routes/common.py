def rt(request):return request.app.state.runtime
async def account(request):return await rt(request).store.authenticate(request.cookies.get("session"))
