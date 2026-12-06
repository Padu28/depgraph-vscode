import { UserService } from '../services/userService';
export const usersRouter = { get: (id: string) => new UserService().get(id) };
