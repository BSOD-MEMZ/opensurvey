import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  HttpCode,
  UseGuards,
  Request,
} from '@nestjs/common';

import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import * as Joi from 'joi';
import { Authentication } from 'src/guards/authentication.guard';

import { EXCEPTION_CODE } from 'src/enums/exceptionCode';
import { HttpException } from 'src/exceptions/httpException';

import { UserService } from '../services/user.service';
import { GetUserListDto } from '../dto/getUserList.dto';

@ApiTags('user')
@ApiBearerAuth()
@Controller('/api/user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @UseGuards(Authentication)
  @Get('/getUserList')
  @HttpCode(200)
  async getUserList(
    @Query()
    queryInfo: GetUserListDto,
  ) {
    const { value, error } = GetUserListDto.validate(queryInfo);
    if (error) {
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }

    const userList = await this.userService.getUserListByUsername({
      username: value.username,
      skip: (value.pageIndex - 1) * value.pageSize,
      take: value.pageSize,
    });

    return {
      code: 200,
      data: userList.map((item) => {
        return {
          userId: item._id.toString(),
          username: item.username,
        };
      }),
    };
  }

  @UseGuards(Authentication)
  @Get('/getUserInfo')
  async getUserInfo(@Request() req) {
    return {
      code: 200,
      data: {
        userId: req.user._id.toString(),
        username: req.user.username,
      },
    };
  }

  /**
   * 用户中心的「个人资料」。
   *
   * 和 `/getUserInfo` 的区别：那个是登录态里的最小信息（其他地方在用），
   * 这个带上昵称与头像，专门给用户中心。
   */
  @UseGuards(Authentication)
  @Get('/profile')
  @HttpCode(200)
  async getProfile(@Request() req) {
    return {
      code: 200,
      data: this.userService.toProfile(req.user),
    };
  }

  /** 修改昵称 / 头像 */
  @UseGuards(Authentication)
  @Post('/profile')
  @HttpCode(200)
  async updateProfile(@Body() reqBody, @Request() req) {
    const { value, error } = Joi.object({
      nickname: Joi.string().allow('').max(32),
      avatar: Joi.string().allow('').max(500),
    }).validate(reqBody);
    if (error) {
      throw new HttpException(
        `参数有误：${error.message}`,
        EXCEPTION_CODE.PARAMETER_ERROR,
      );
    }
    // 头像地址只允许 http(s) 或站内绝对路径，挡住 javascript: 之类的怪协议
    if (value.avatar && !/^(https?:\/\/|\/)/i.test(value.avatar.trim())) {
      throw new HttpException(
        '头像地址必须是 http(s) 链接或站内路径',
        EXCEPTION_CODE.PARAMETER_ERROR,
      );
    }

    const user = await this.userService.updateProfile({
      userId: req.user._id.toString(),
      nickname: value.nickname,
      avatar: value.avatar,
    });
    return {
      code: 200,
      data: this.userService.toProfile(user),
    };
  }

  /** 修改密码：必须提供旧密码 */
  @UseGuards(Authentication)
  @Post('/password')
  @HttpCode(200)
  async changePassword(@Body() reqBody, @Request() req) {
    const { value, error } = Joi.object({
      oldPassword: Joi.string().allow('').required(),
      newPassword: Joi.string().min(1).max(64).required(),
    }).validate(reqBody);
    if (error) {
      throw new HttpException(
        `参数有误：${error.message}`,
        EXCEPTION_CODE.PARAMETER_ERROR,
      );
    }
    if (value.oldPassword === value.newPassword) {
      throw new HttpException(
        '新密码不能与原密码相同',
        EXCEPTION_CODE.PARAMETER_ERROR,
      );
    }

    await this.userService.changePassword({
      userId: req.user._id.toString(),
      oldPassword: value.oldPassword,
      newPassword: value.newPassword,
    });
    return { code: 200, data: true };
  }
}
