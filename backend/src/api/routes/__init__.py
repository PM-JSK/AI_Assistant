from . import health, sessions, tasks, jobs, documents
def routers(settings):
    return [module.build_router(settings) for module in (health, sessions, tasks, jobs, documents,)]
